/* Post pipeline: HDR scene -> bloom -> filmic tone map, grade, grain, sRGB.
   Falls back to a direct ACES render when ?q=low. Resolution scales itself to hold frame rate. */
(function () {
  const FinalShader = {
    uniforms: {
      tDiffuse: { value: null },
      uExposure: { value: 1.0 },
      uTime: { value: 0 },
      uAberr: { value: 0.0 },
      uHurt: { value: 0.0 },
      uGrain: { value: 0.035 },
      uVig: { value: 0.32 },
      uFlash: { value: 0.0 }
    },
    vertexShader: "varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
    fragmentShader: [
      "uniform sampler2D tDiffuse;",
      "uniform float uExposure,uTime,uAberr,uHurt,uGrain,uVig,uFlash;",
      "varying vec2 vUv;",
      "vec3 aces(vec3 x){const float a=2.51,b=0.03,c=2.43,d=0.59,e=0.14;return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.0,1.0);}",
      "vec3 toSRGB(vec3 c){return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));}",
      "void main(){",
      "  vec2 uv=vUv; vec2 d=uv-0.5; float r2=dot(d,d);",
      "  vec2 off=d*(r2*uAberr+uAberr*0.15);",
      "  vec3 col=vec3(texture2D(tDiffuse,uv+off).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv-off).b);",
      "  col*=uExposure;",
      "  col+=vec3(1.0,0.8,0.55)*uFlash;",
      "  col=mix(col,col*vec3(1.7,0.32,0.28),uHurt*smoothstep(0.08,0.55,r2*2.2));",
      "  col=aces(col);",
      "  float l=dot(col,vec3(0.2126,0.7152,0.0722));",
      "  col=mix(col*vec3(0.93,0.99,1.09),col*vec3(1.07,1.0,0.9),smoothstep(0.05,0.65,l));",
      "  col=mix(vec3(l),col,1.1);",
      "  col=toSRGB(col);",
      "  col*=1.0-uVig*smoothstep(0.12,0.62,r2*2.0);",
      "  float n=fract(sin(dot(uv*vec2(1920.0,1080.0)+fract(uTime)*91.7,vec2(12.9898,78.233)))*43758.5453);",
      "  col+=(n-0.5)*uGrain;",
      "  gl_FragColor=vec4(col,1.0);",
      "}"
    ].join("\n")
  };

  const Post = {
    on: false,
    composer: null,
    bloom: null,
    finalPass: null,
    renderer: null,
    scale: 1,
    base: 1,
    msaa: false,
    ema: 16,
    since: 0,
    low: false,

    init: function (renderer, scene, camera, opts) {
      opts = opts || {};
      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.low = !!opts.low;
      this.base = Math.min(window.devicePixelRatio || 1, 1.25);
      renderer.setPixelRatio(this.base);
      renderer.setSize(window.innerWidth, window.innerHeight);
      if (this.low || !THREE.EffectComposer) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.95;
        this.on = false;
        return;
      }
      renderer.toneMapping = THREE.NoToneMapping;
      this.on = true;
      const w = window.innerWidth, h = window.innerHeight;
      const pr = this.base;
      const rtOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
      let rt;
      if (renderer.capabilities.isWebGL2 && THREE.WebGLMultisampleRenderTarget) {
        rt = new THREE.WebGLMultisampleRenderTarget(w * pr, h * pr, rtOpts);
        rt.samples = 4;
        this.msaa = true;
      } else {
        rt = new THREE.WebGLRenderTarget(w * pr, h * pr, rtOpts);
      }
      this.composer = new THREE.EffectComposer(renderer, rt);
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.composer.addPass(new THREE.RenderPass(scene, camera));
      this.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.5, 0.6, 1.35);
      this.composer.addPass(this.bloom);
      this.finalPass = new THREE.ShaderPass(FinalShader);
      this.composer.addPass(this.finalPass);
    },

    resize: function () {
      if (!this.renderer) return;
      const w = window.innerWidth, h = window.innerHeight;
      const pr = this.base * this.scale;
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(w, h);
      if (this.composer) {
        this.composer.setPixelRatio(pr);
        this.composer.setSize(w, h);
      }
    },

    setScale: function (s) {
      s = Math.max(0.5, Math.min(1, s));
      if (Math.abs(s - this.scale) < 0.01) return;
      this.scale = s;
      this.resize();
    },

    uniforms: function () { return this.finalPass ? this.finalPass.uniforms : null; },

    // Call once per frame with the real frame time. Adjusts resolution to hold ~50+ fps.
    watch: function (dt) {
      if (!this.on) return;
      this.ema += (dt * 1000 - this.ema) * 0.05;
      this.since += dt;
      if (this.since < 1.6) return;
      this.since = 0;
      if (this.ema > 21 && this.scale > 0.5) this.setScale(this.scale - 0.1);
      else if (this.ema < 13.5 && this.scale < 1) this.setScale(this.scale + 0.05);
      if (this.bloom) this.bloom.enabled = !(this.scale <= 0.55 && this.ema > 26);
    },

    render: function (dt, game) {
      if (!this.on) { this.renderer.render(this.scene, this.camera); return; }
      const u = this.finalPass.uniforms;
      u.uTime.value = (u.uTime.value + dt) % 1000;
      if (game) {
        u.uHurt.value = game.hurt || 0;
        u.uAberr.value = game.aberr || 0;
        u.uFlash.value = game.flash || 0;
        u.uExposure.value = game.exposure || 1;
      }
      this.composer.render(dt);
    }
  };

  window.ArenaPost = Post;
})();

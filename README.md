# Grok 4 Arena

A coliseum wave shooter. Open `index.html` in Chrome or Edge.

![Wave 7 in the coliseum](docs/screenshots/hero-combat.jpg)

![Warden fight on the sunwell](docs/screenshots/sunwell-warden.jpg)

## Controls

- **WASD** move, **mouse** look
- **Click** fire, **right mouse** aim
- **Shift** or **Space** dash through enemies and shots
- **Q** throw a bomb
- **Esc** pause (look sensitivity and mute live there)
- **M** mute

Stand in the gold sunwell and your shots pierce a second target, for double score. You also take more damage there.

Every fifth wave a Warden drops. Kill it, hold the ring, and the next wave starts after a breath.

Best score is kept on this PC.

## Look and sound

The arena renders in HDR: PBR materials, a real sky lighting the scene (image-based light plus a shadow-casting sun), 4x MSAA, bloom, filmic tone mapping, grain and a vignette. The resolution scales itself to hold the frame rate. Add `?q=low` to the address for a cheaper path (no post-processing, smaller shadows).

Every sound is synthesized live, with no audio files. Weapons are layered, enemies are positional, the coliseum has its own reverb, and the music is an adaptive score that builds with the wave, the number of enemies, your combo and the Warden. Headphones recommended.

Test hooks: `?test=1` (game logic self-test, title shows PASS), `?audiotest=24` (renders the mix offline and reports peak and RMS), `?shot` (scenery preview, add `&still` to freeze one frame, `&q=low` for the cheap path).

## Files

- `arena.js` game logic. `world.js` scenery and lighting. `mobs.js` enemy models. `fx.js` particles. `post.js` post-processing. `audio.js` sound engine.
- `assets.js` holds the textures and sky embedded as data, so the game still opens straight from a file.
- `three.min.js` is three.js r134; `three-extras.js` bundles its RGBELoader and EffectComposer/bloom passes.

## Credits

Ground, wall, marble and plate textures and the sunset sky are CC0 from [Poly Haven](https://polyhaven.com). three.js is MIT.

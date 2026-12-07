# MiniRun Audio Assets & Licensing

All engine audio recordings and driving sound effects included in `packages/client/public/audio/` are **original procedural acoustic recordings** synthesized via [scripts/generate-v8-audio.mjs](scripts/generate-v8-audio.mjs) specifically for **MiniRun (RouzRun)** and dedicated to the public domain under **CC0 1.0 Universal (No Rights Reserved)** so the entire repository can be freely redistributed, forked, and deployed on GitHub without copyright restrictions.

## Engine Audio Layers (`packages/client/public/audio/engine/`)
All engine loops model a naturally aspirated 90-degree cross-plane V8 firing schedule (`1-8-4-3-6-5-7-2`) with dual-bank asymmetric pulse spacing, dual-resonator exhaust muffler waveguides, warm low-pass filtering, and exact integer 4-stroke cycle periods for seamless zero-pop looping:

| File | Description | Base RPM | Format | License |
| --- | --- | --- | --- | --- |
| `v8_idle.wav` | Deep V8 idle lope | 850 RPM | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `v8_low.wav` | Low-RPM warm pull | 2100 RPM | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `v8_mid.wav` | Mid-range punchy growl | 3800 RPM | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `v8_high.wav` | High-RPM performance roar | 5750 RPM | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `v8_full_throttle.wav` | Full-load open intake & exhaust roar | 6650 RPM | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `v8_decel.wav` | Coasting / overrun exhaust burble | 3200 RPM | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `v8_shift.wav` | Sequential transmission gear-shift thud/blip | One-shot | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `v8_exhaust_pop.wav` | Off-throttle exhaust overrun crackle | One-shot | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |

## Driving & Environment SFX (`packages/client/public/audio/sfx/`)
| File | Description | Format | License |
| --- | --- | --- | --- |
| `tire_roll.wav` | Continuous road tread rolling texture (surface-filtered in real time) | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `tire_screech.wav` | Multi-band resonant tire slip / drift squeal | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `wind_rush.wav` | Speed- & altitude-reactive aerodynamic wind rush | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |
| `nitro_whoosh.wav` | Deep boost afterburner turbine & combustion roar | 22.05 kHz 16-bit mono WAV | CC0 1.0 Universal |

## Optional Drop-In External CC0 Recordings
`EngineAudioSystem` supports dropping external CC0 WAV/OGG engine loops directly into `packages/client/public/audio/engine/` under the same filenames (such as `domasx2`'s CC0 *"Racing car engine sound loops"* on OpenGameArt.org) with zero code changes required.

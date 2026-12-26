# Open Islamabad

**[Play it in your browser](https://open-islamabad.pages.dev)** (a first visit downloads about 34 MB)

Explore Islamabad in the browser: on foot, at the wheel, in a taxi, on the Metro Bus, under a paraglider, in an F-16 or as a drone. The streets, buildings and hills are laid out from open map data. Faisal Mosque, the Pakistan Monument, the Centaurus, COMSATS University and the Metro stations are modelled by hand.

Made with Three.js, TypeScript, Vite, Rapier and Blender.

## Run it

You need [Node.js](https://nodejs.org), [uv](https://docs.astral.sh/uv/) and [Git LFS](https://git-lfs.com). Run `git lfs install` before you clone, or the models will be missing.

```
npm install
npm run data      # download the raw map data into data/ (about 700 MB)
npm run map       # turn it into the map the game loads
npm run weather   # optional: saved weather, for when the live kind cannot be reached
npm run dev
```

The map is not kept in Git, so the game does not start until `npm run map` has been run.

`npm run build` puts the finished game in `dist`, with the models and the map packed smaller for the game to unpack. It is all static files, so any web host will do.

## Controls

| Key | |
|---|---|
| 1 to 9 | Walk, drive, paraglide, drone, drive a taxi, take a taxi, Metro Bus, F-16, motorbike |
| Arrows | Move |
| F | Get in, get out, or talk |
| G | Go somewhere |
| T, N, M | Time of day, minimap, sound |
| P | Photo mode |
| B | Motion blur on or off |

In the F-16:

| Key | |
|---|---|
| ← → | Roll. Leaning over is enough to turn |
| ↓ ↑ | Climb, dive |
| W S | Faster, slower |
| Shift | Afterburner, which takes it past the speed of sound |
| A D | Rudder |
| Q E | Barrel roll to the left or right |
| R, V | Loop, or half of one to turn back over the top |
| Space | Green and white smoke |
| C | From behind, from the cockpit, or from outside as it goes past |
| F | Eject |

It pulls up by itself if it is about to fly into the ground, as the real one does.

## Models

They are built by scripts, so Blender is only needed to change them. Each has its own command, such as `npm run mosque` or `npm run taxi`: see `package.json`. The commands expect Blender in the macOS Applications folder.

A few are made in the game itself as it starts, and need no command: the motorbikes (`src/motorbike.ts`), the painted trucks (`src/truck.ts`, with their pictures in `src/truck-art.ts`), and the buildings at the top of Jinnah Avenue.

The people on the motorbikes are the same ones who walk the streets. `npm run riders` works out how they sit, and does not need Blender.

The private cars follow the Honda Civic, Toyota Corolla and Suzuki Alto common in the city, measured from openly licensed photos on Wikimedia Commons. They carry no maker's name or badge.

The F-16 follows a public domain drawing on Wikimedia Commons, with a made-up number. `npm run jet` builds it and paints its texture.

The clouds and the rain are made in Blender too, with `npm run clouds` and `npm run rain`, and photographed for the game to draw. The clouds are lit from six sides, so that the game can light them for any time of day. They take the best part of an hour.

To see some weather, add `?weather=` and a [WMO code](https://open-meteo.com/en/docs#weather_variable_documentation) to the address: 2 for scattered clouds, 3 for overcast or 65 for heavy rain. `&time=evening` picks the time of day.

## Ground up close

Asphalt, paving, soil and gravel take their grain from photographs, and their colours from the game. `npm run ground` fetches the photographs and packs each into one grey picture of how light it is, how high, and how far it leans. The shader is in `src/ground.ts`.

## Light and lens

On a computer each frame is finished in `src/picture.ts`: sunbeams between trees and buildings, glow round bright lights, colours for the time of day, an eye that gets used to light and dark, motion blur, and air that shimmers behind the jet and over hot roads. Wet roads and water reflect the frame before, which is in `src/reflections.ts`. Phones go without all of this.

Photo mode (P) holds everything still while you move the camera, zoom, tilt it, click what should be sharp and save the picture.

## Ground pictures

The roads and parks seen from a distance are pictures, drawn as you play and then packed small for the graphics card. The packing is done by `src/bc7.c`, compiled to WebAssembly. `npm run packer` compiles it again after a change, and needs only uv.

## Sounds

Footsteps, rain, trees and crickets are recordings, softened and cut up by `npm run sounds`. The wind, the road, the engine and the music are made as you play.

## Licence

The code and the models are under the [MIT licence](LICENSE). The data they are made from keeps its own terms:

- **Map:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL. This covers `public/routes/red-line.json`, `art/comsats-plan.json`, `public/models/comsats.json` and the map you generate.
- **Buildings:** also Microsoft building footprints, under the ODbL.
- **Terrain:** Copernicus DEM, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.
- **Weather:** [Open-Meteo](https://open-meteo.com/), CC BY 4.0.
- **People:** bodies and some of the clothes are from [MakeHuman](http://www.makehumancommunity.org), CC0. Hair, beards and moustaches are grown by `tools/person_hair.py`.
- **Ground:** photographs from [Poly Haven](https://polyhaven.com), all CC0: Asphalt Pit Lane, Brick Pavement 03, Dry Ground Rocks and Floor Pebbles 01.
- **Sounds:** from [OpenGameArt](https://opengameart.org), all CC0: footsteps by Fantozzi, qubodup, Corsica_S and TinyWorlds, and field recordings by yorgen of Australwaves.

If you publish the game, keep the credits at the foot of the screen.

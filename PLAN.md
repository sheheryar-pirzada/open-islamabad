# Open world Islamabad: setup and plan

A browser game where people explore Islamabad on foot, by car and in the air. The main goal is to map the city as beautifully as possible. There are no races, rivals or police.

**Tech:** Three.js, TypeScript, Vite, Rapier physics, Blender, OpenStreetMap data.

---

## Part 1: Remaining setup

Already done: tools installed, Vite project created, packages installed, `git init`.

Run everything below from inside the `islamabad` project folder.

### 1. Turn on Git LFS

Git LFS stores large model files properly. Do this before adding any models.

```
git lfs install
git lfs track "*.blend" "*.glb"
```

This creates a `.gitattributes` file. Keep it in the project.

### 2. Create the folders

Windows (PowerShell):

```powershell
mkdir data, art/blender, art/photos, public/models
```

Mac or Linux:

```bash
mkdir -p data art/blender art/photos public/models
```

| Folder | What goes in it |
|---|---|
| `data` | Downloaded map and elevation files |
| `art/blender` | Blender source files (`.blend`) |
| `art/photos` | Your own reference photos |
| `public/models` | Exported models the game loads (`.glb`) |

### 3. Keep the map downloads out of Git

They are large and can be downloaded again. Add these lines to the end of `.gitignore`:

```
data/
*.blend1
```

### 4. Download the map data

Save these into `data`:

- [ ] **Roads, buildings and places:** the Pakistan extract from Geofabrik
  - Page: https://download.geofabrik.de/asia/pakistan.html
  - File: `pakistan-latest.osm.pbf`
- [ ] **Terrain:** Copernicus GLO-30 elevation, the two tiles around Islamabad
  - `N33 E072`: https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N33_00_E072_00_DEM/Copernicus_DSM_COG_10_N33_00_E072_00_DEM.tif
  - `N33 E073`: https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N33_00_E073_00_DEM/Copernicus_DSM_COG_10_N33_00_E073_00_DEM.tif

There is no need to open or convert them.

### 5. Set up Blender

In a new file, open Scene Properties, then Units:

- Unit System: **Metric**
- Unit Scale: **1.0**
- Length: **Meters**

Then choose File > Defaults > Save Startup File, so every new file starts this way.

Rules for every model:

- 1 Blender unit = 1 metre.
- Put a building's origin at ground level, in the centre of its footprint.
- Apply rotation and scale before exporting (Ctrl+A, then Rotation & Scale).
- Export as glTF Binary (`.glb`) into `public/models`.
- Use lowercase names with hyphens, such as `faisal-mosque.glb`.

### 6. Check that it runs, then save

```
npm run dev
```

Open the address it prints. You should see the Vite starter page. Stop it with Ctrl+C, then:

```
git add .
git commit -m "Project setup"
```

### 7. Connect the folder to Claude

Open the chat in the Claude desktop app on this PC, choose **Add folder** from the + menu, and pick the `islamabad` folder. The next job is the grey city (stage 1 below).

---

## Part 2: The plan

### The map

Flying puts the whole city in view, so it is built in three levels of detail.

| Level | Area | Detail |
|---|---|---|
| Showcase | 6 to 8 districts | Hand-finished, good at walking distance |
| City | The main sectors | Real roads and footprints, generated buildings, real greenery patterns |
| Horizon | Margallas, outskirts, Rawal Lake | Real terrain, simple buildings and trees |

Showcase districts, in order:

1. Faisal Mosque and the foot of the hills
2. Daman-e-Koh and the Pir Sohawa road
3. Blue Area and the Centaurus
4. F-6 and F-7 markets
5. Pakistan Monument, Shakarparian and Lok Virsa
6. Constitution Avenue, exteriors only
7. Saidpur Village
8. Rawal Lake

### What makes it beautiful

- **Light:** a full day cycle, with hazy sunrises, golden evenings and city lights from the hills
- **Trees:** Islamabad is very green, so they matter as much as the buildings
- **Seasons:** spring jacaranda, monsoon clouds and winter fog
- **Life:** traffic, chai stalls, painted trucks, Urdu signs, and monkeys in the Margallas
- **Sound:** birds, markets, rain and distant traffic

### Getting around

- **On foot:** walk, run, climb stairs and follow hill trails. Only a few interiors.
- **Car:** relaxed, believable driving. Get in and out anywhere.
- **Flying:** a paraglider launched from the hills, plus a free drone camera
- **Reasons to explore:** places to discover, short histories, photo mode, viewpoints and fast travel

### Buildings and models

| Type | Examples | Approach |
|---|---|---|
| Landmarks | Faisal Mosque, Centaurus, Pakistan Monument | Modelled individually in Blender from photos |
| Recognizable | Known offices, markets and plazas | Real shape and height, custom front |
| Everyday | Houses, shops, apartments | Real footprints with a reusable kit of walls, gates, balconies, shopfronts and rooftop tanks |
| Moving things | Cars, taxis, painted trucks, buses, paraglider | Modelled in Blender with separate moving parts |

### Build order

| Stage | Result | Done when |
|---|---|---|
| 1. Grey city | Real terrain, roads and building blocks | You can fly over it and recognize Islamabad |
| 2. Movement | Walking, driving and paragliding | Switching between them feels smooth |
| 3. First district | Faisal Mosque at final quality | It looks good on foot and from the air |
| 4. City kit | Generated houses, shops, walls and trees | Ordinary sectors no longer look grey |
| 5. More districts | The rest of the list, one at a time | Each one matches the first |
| 6. Life and polish | Traffic, people, weather, sound, discoveries | It is enjoyable with no set goal |

### Performance targets

These are starting targets, to be adjusted after testing on real devices.

- About 60 fps on a mid-range laptop and 30 fps on a phone
- Under 30 MB downloaded before the player can move
- The city loads in tiles around the player, with simpler versions far away

### Risks

- **Size:** flying is the hardest test of loading and speed, so the grey city comes first.
- **Missing data:** some buildings will have no footprint or height. Fill gaps from other open datasets, and check important towers by hand.
- **Map licence:** credit "© OpenStreetMap contributors" in the game. Sharing a modified map database can carry extra obligations under its ODbL licence.
- **Photos:** use your own or openly licensed ones. Do not trace Google imagery or use it for textures.
- **Real places and brands:** use invented shop and car brands. Get legal advice before selling the game.
- **Sensitive sites:** government buildings are exteriors only, and the mosque is treated respectfully, with no vehicles in its courtyard.

### To decide

- The weakest phone or laptop the game must run on
- The game's name

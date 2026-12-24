/** Plazas of I-8 Markaz. The names and places are from OpenStreetMap. */

/** How the floors above the shops look: bands of glass, stone with tall windows, blue glass behind sloping grey panels, or glass behind
 * a lattice that is lit in amber. */
export const [RIBBONS, STONEWORK, PANELS, LATTICE] = [0, 1, 2, 3]

interface Plaza { name: string; x: number; z: number; style?: number }

export const PLAZAS: Plaza[] = [
  { name: 'CITY CENTER', x: 1351, z: 3514, style: PANELS }, // bent round the edge of the roundabout
  { name: 'EOBI PLAZA', x: 1464, z: 3541, style: RIBBONS },
  { name: 'MB CITY PLAZA', x: 1350, z: 3431, style: STONEWORK },
  { name: 'AHMED CENTER', x: 1307, z: 3422 },
  { name: 'ANEEQUE ARCADE', x: 1405, z: 3404 },
  { name: 'HUZAIFA CENTER', x: 1397, z: 3443 },
  { name: 'ROSE 1 PLAZA', x: 1456, z: 3462 },
  { name: 'THE INTERLACE', x: 1504, z: 3633, style: LATTICE },
  { name: 'PAKLAND BUSINESS CENTER', x: 1494, z: 3687 },
  { name: 'LARAIB PLAZA', x: 1463, z: 3734 },
  { name: 'VIP PLAZA', x: 1331, z: 3687 },
  { name: 'EXECUTIVE CENTER', x: 1315, z: 3731 },
  { name: 'PLAZA 2000', x: 1279, z: 3690 },
  { name: 'ZAKI CENTRE', x: 1246, z: 3676 },
]

/** The one whose middle is at a place, or -1. */
export const plazaAt = (x: number, z: number) => PLAZAS.findIndex((it) => Math.hypot(it.x - x, it.z - z) < 14)

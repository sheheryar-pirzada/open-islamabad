/**
 * How people sit on the motorbike of src/motorbike.ts: their joints are bent until the hands and feet are where they should
 * be. tools/build_riders.mjs does it once for the riders in traffic, and src/avatar.ts as the player rides, so this imports
 * nothing but three. Everything is in metres, beside the motorbike, which faces -z and stands on the ground.
 */
import * as THREE from 'three'

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const UP = V(0, 1, 0)

/**
 * `hips` is where they sit, `turn` which way they face, `bow` how far they lean forwards, and `twist` how far the chest
 * turns. Wrists and ankles are for the left and then the right, and so are the ways that elbows and knees point.
 * `grip` is how far the fingers close.
 */
export interface Pose {
  body: 'man' | 'woman'
  hips: THREE.Vector3; turn: number; bow: number; twist: number; nod: number; grip: number
  wrists: THREE.Vector3[]; elbows: THREE.Vector3[]; hold: THREE.Vector3
  ankles: THREE.Vector3[]; knees: THREE.Vector3[]; toes: THREE.Vector3
}

export const POSES: Record<'ride' | 'behind' | 'aside', Pose> = {
  ride: { body: 'man', hips: V(0, 0.875, 0.2), turn: 0, bow: 0.42, twist: 0, nod: -0.34, grip: 1,
    wrists: [V(-0.315, 1.005, -0.085), V(0.315, 1.005, -0.085)], elbows: [V(-0.9, -0.7, 0.5), V(0.9, -0.7, 0.5)], hold: V(0, -0.35, -1),
    ankles: [V(-0.165, 0.335, 0.165), V(0.165, 0.335, 0.165)], knees: [V(-0.2, 0.35, -1), V(0.2, 0.35, -1)], toes: V(0, -0.35, -1) },
  behind: { body: 'man', hips: V(0, 0.9, 0.56), turn: 0, bow: 0.28, twist: 0, nod: -0.2, grip: 0.25,
    wrists: [V(-0.205, 1.03, 0.3), V(0.205, 1.03, 0.3)], elbows: [V(-0.8, -0.8, 0.5), V(0.8, -0.8, 0.5)], hold: V(0, -0.25, -1),
    ankles: [V(-0.18, 0.43, 0.44), V(0.18, 0.43, 0.44)], knees: [V(-0.3, 0.4, -1), V(0.3, 0.4, -1)], toes: V(0, -0.3, -1) },
  // Side-saddle, with the feet towards the kerb, a hand on the rider and the other in the lap.
  aside: { body: 'woman', hips: V(0.02, 0.89, 0.53), turn: Math.PI / 2, bow: 0.2, twist: -0.45, nod: -0.15, grip: 0.2,
    wrists: [V(-0.27, 1.0, 0.52), V(-0.19, 1.1, 0.27)], elbows: [V(-0.2, -0.7, 0.9), V(-0.6, -0.9, 0.1)], hold: V(-0.35, -0.2, -0.9),
    ankles: [V(-0.4, 0.43, 0.6), V(-0.4, 0.43, 0.46)], knees: [V(-1, 0.5, 0), V(-1, 0.5, 0)], toes: V(-1, -0.45, 0) },
}

/** The left foot on the road, for when it stops: the ankle, and the ways the knee and toes point. */
const DOWN = { ankle: V(-0.33, 0.125, 0.1), knee: V(-0.55, 0.3, -1), toes: V(-0.2, -0.55, -1) }

const about = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), angle)

export class Seating {
  private bones: Map<string, THREE.Object3D>
  /** How the limbs were bent before they were reached out, to start from there each time. */
  private loose = new Map<string, THREE.Quaternion>()

  /** The bones by name, bent as in the "sit" clip, with their places in the world up to date. */
  constructor(bones: Map<string, THREE.Object3D>) {
    this.bones = bones
  }

  /** Where a bone is. */
  at(bone: string) {
    return new THREE.Vector3().setFromMatrixPosition(this.bones.get(bone)!.matrixWorld)
  }

  private facing(bone: THREE.Object3D) {
    const turn = new THREE.Quaternion()
    bone.matrixWorld.decompose(new THREE.Vector3(), turn, new THREE.Vector3())
    return turn
  }

  /** Turn a bone, and all that hangs from it, about where it is. */
  private turn(name: string, by: THREE.Quaternion) {
    const bone = this.bones.get(name)!
    bone.quaternion.copy(this.facing(bone.parent!).invert().multiply(by.clone().multiply(this.facing(bone))))
    bone.updateWorldMatrix(false, true)
  }

  private point(bone: string, end: string, way: THREE.Vector3) {
    this.turn(bone, new THREE.Quaternion().setFromUnitVectors(this.at(end).sub(this.at(bone)).normalize(), way.clone().normalize()))
  }

  /** Bend a limb so that its end is in a place, with the joint in the middle pointing one way. Returns how far off it is. */
  private reach([upper, lower, end]: string[], goal: THREE.Vector3, way: THREE.Vector3) {
    const [from, a, b] = [this.at(upper), this.at(upper).distanceTo(this.at(lower)), this.at(lower).distanceTo(this.at(end))]
    const line = goal.clone().sub(from)
    const long = Math.min(line.length(), (a + b) * 0.995)
    line.normalize()
    const side = way.clone().addScaledVector(line, -way.dot(line)).normalize()
    const near = (a * a - b * b + long * long) / (2 * long)
    const joint = from.clone().addScaledVector(line, near).addScaledVector(side, Math.sqrt(Math.max(a * a - near * near, 0)))
    this.point(upper, lower, joint.sub(from))
    this.point(lower, end, goal.clone().sub(this.at(lower)))
    return this.at(end).distanceTo(goal)
  }

  private leg(side: 'l' | 'r', ankle: THREE.Vector3, knee: THREE.Vector3, toes: THREE.Vector3) {
    const upper = this.bones.get(`thigh_${side}`)!
    const thigh = this.facing(upper)
    const off = this.reach([`thigh_${side}`, `calf_${side}`, `foot_${side}`], ankle, knee)
    // The front of the kameez lies over the thighs.
    const moved = this.facing(upper).multiply(thigh.invert())
    this.turn(`skirt_f${side}`, new THREE.Quaternion().slerp(moved, 0.8))
    this.point(`foot_${side}`, `ball_${side}`, toes)
    return off
  }

  private arm(side: 'l' | 'r', wrist: THREE.Vector3, elbow: THREE.Vector3, hold: THREE.Vector3) {
    const off = this.reach([`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`], wrist, elbow)
    this.point(`hand_${side}`, `middle_01_${side}`, hold)
    // Palms down, so that the knuckles are level.
    const across = this.at(`index_01_${side}`).sub(this.at(`pinky_01_${side}`)).normalize()
    const along = this.at(`middle_01_${side}`).sub(this.at(`hand_${side}`)).normalize()
    const level = V(0, 1, 0).cross(along).normalize().multiplyScalar(side === 'l' ? -1 : 1)
    this.turn(`hand_${side}`, about(along, Math.atan2(along.dot(across.clone().cross(level)), across.dot(level))))
    return off
  }

  private fingers(side: 'l' | 'r', grip: number) {
    const along = this.at(`middle_01_${side}`).sub(this.at(`hand_${side}`)).normalize()
    const knuckles = this.at(`index_01_${side}`).sub(this.at(`pinky_01_${side}`)).normalize().multiplyScalar(side === 'l' ? 1 : -1)
    for (const finger of ['index', 'middle', 'ring', 'pinky']) {
      // Straighten each from the clip first, in line with the hand, and then close it.
      ;[0.75, 1.25, 0.9].forEach((bend, k) => {
        const [bone, next] = [`${finger}_0${k + 1}_${side}`, `${finger}_0${k + 2}_${side}`]
        if (this.bones.has(next)) this.point(bone, next, along.clone().applyAxisAngle(knuckles, -[0.75, 2.0, 2.9][k] * grip))
        else this.turn(bone, about(knuckles, -0.5 * bend * grip))
      })
    }
  }

  /** Take a seat. Returns how many metres the worst of the hands and feet is from where it should be. */
  sit(pose: Pose): number {
    const right = V(1, 0, 0).applyAxisAngle(UP, pose.turn)
    this.turn('pelvis', about(UP, pose.turn))
    const pelvis = this.bones.get('pelvis')!
    pelvis.position.copy(pelvis.parent!.worldToLocal(pose.hips.clone()))
    pelvis.updateWorldMatrix(false, true)
    for (const bone of ['spine_01', 'spine_02', 'spine_03']) {
      this.turn(bone, about(right, -pose.bow / 3))
      this.turn(bone, about(UP, pose.twist / 3))
    }
    // The clip looks down a little, as it hangs from a glider, so look where the road goes.
    this.turn('neck_01', about(right, -pose.nod / 2))
    this.turn('head', about(right, -pose.nod / 2))
    for (const bone of ['neck_01', 'head', 'thigh_l', 'calf_l', 'foot_l', 'skirt_fl', ...['l', 'r'].flatMap((side) => [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`])]) {
      this.loose.set(bone, this.bones.get(bone)!.quaternion.clone())
    }
    let off = 0
    ;(['l', 'r'] as const).forEach((side, i) => {
      off = Math.max(off, this.leg(side, pose.ankles[i], pose.knees[i], pose.toes), this.arm(side, pose.wrists[i], pose.elbows[i], pose.hold))
      this.fingers(side, pose.grip)
    })
    return off
  }

  /**
   * Once seated to ride, keep hold of the bars as they turn. `bars` is where those have gone, `foot` from 0 to 1 how far
   * the left foot is down on the road, and `lean` how far the motorbike leans to the left, in radians.
   */
  steer(bars: THREE.Matrix4, foot: number, lean: number) {
    const { ride } = POSES
    for (const [bone, turn] of this.loose) this.bones.get(bone)!.quaternion.copy(turn)
    for (const bone of ['neck_01', 'thigh_l', 'skirt_fl', 'upperarm_l', 'upperarm_r']) this.bones.get(bone)!.updateWorldMatrix(false, true)
    // Keep the eyes level in a bend, and look through it.
    for (const bone of ['neck_01', 'head']) this.turn(bone, about(UP, lean * 0.3).multiply(about(V(0, 0, 1), -lean * 0.3)))
    const between = (a: THREE.Vector3, b: THREE.Vector3) => a.clone().lerp(b, foot)
    const ankle = between(ride.ankles[0], DOWN.ankle)
    ankle.x -= Math.sin(foot * Math.PI) * 0.06 // out round the peg on the way
    this.leg('l', ankle, between(ride.knees[0], DOWN.knee), between(ride.toes, DOWN.toes))
    ;(['l', 'r'] as const).forEach((side, i) =>
      this.arm(side, ride.wrists[i].clone().applyMatrix4(bars), ride.elbows[i], ride.hold.clone().transformDirection(bars)))
  }
}

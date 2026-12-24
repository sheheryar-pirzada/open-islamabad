/**
 * Seat the people from public/models on a motorbike, by bending the joints of their "sit" clip until the hands and feet
 * are where they should be. Only the bones are kept, in public/models/riding.json, for the figures in crowd.glb, which
 * have the same ones. Used by src/riders.ts. The places are in metres, for the motorbike in src/motorbike.ts.
 */
import { readFile, writeFile } from 'node:fs/promises'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const V = (...p) => new THREE.Vector3(...p)

/**
 * `hips` is where they sit, `turn` which way they face, `bow` how far they lean forwards, and `twist` how far the chest
 * turns. Wrists and ankles are for the left and then the right, and so are the ways that elbows and knees point.
 * `grip` is how far the fingers close.
 */
const POSES = {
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

const out = {}
for (const [name, pose] of Object.entries(POSES)) {
  const file = await readFile(`public/models/${pose.body}.glb`)
  const { scene, animations } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '')
  scene.updateMatrixWorld(true)
  let skeleton
  scene.traverse((it) => { if (it.isSkinnedMesh) skeleton ??= it.skeleton })
  // From the packed numbers to metres, standing as modelled, as in tools/build_crowd.mjs.
  const shut = new THREE.Matrix4().multiplyMatrices(skeleton.bones[0].matrixWorld, skeleton.boneInverses[0]).invert()
  const bones = Object.fromEntries(skeleton.bones.map((bone) => [bone.name, bone]))
  const mixer = new THREE.AnimationMixer(scene)
  mixer.clipAction(animations.find((it) => it.name === 'sit')).play()
  mixer.setTime(0)
  scene.updateMatrixWorld(true)

  const at = (bone) => bones[bone].getWorldPosition(V())
  const facing = (bone) => bones[bone].getWorldQuaternion(new THREE.Quaternion())
  /** Turn a bone, and all that hangs from it, about where it is. */
  const turn = (bone, by) => {
    const parent = bones[bone].parent.getWorldQuaternion(new THREE.Quaternion())
    bones[bone].quaternion.copy(parent.invert().multiply(by.clone().multiply(facing(bone))))
    scene.updateMatrixWorld(true)
  }
  const about = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), angle)
  const point = (bone, end, way) => turn(bone, new THREE.Quaternion().setFromUnitVectors(at(end).sub(at(bone)).normalize(), way.clone().normalize()))
  /** Bend a limb so that its end is in a place, with the joint in the middle pointing one way. */
  const reach = ([upper, lower, end], goal, way) => {
    const [from, a, b] = [at(upper), at(upper).distanceTo(at(lower)), at(lower).distanceTo(at(end))]
    const line = goal.clone().sub(from)
    const long = Math.min(line.length(), (a + b) * 0.995)
    line.normalize()
    const side = way.clone().addScaledVector(line, -way.dot(line)).normalize()
    const near = (a * a - b * b + long * long) / (2 * long)
    const joint = from.clone().addScaledVector(line, near).addScaledVector(side, Math.sqrt(Math.max(a * a - near * near, 0)))
    point(upper, lower, joint.sub(from))
    point(lower, end, goal.clone().sub(at(lower)))
    return at(end).distanceTo(goal)
  }

  const right = V(1, 0, 0).applyAxisAngle(V(0, 1, 0), pose.turn)
  turn('pelvis', about(V(0, 1, 0), pose.turn))
  const parent = bones.pelvis.parent
  bones.pelvis.position.copy(parent.worldToLocal(pose.hips.clone()))
  scene.updateMatrixWorld(true)
  for (const bone of ['spine_01', 'spine_02', 'spine_03']) {
    turn(bone, about(right, -pose.bow / 3))
    turn(bone, about(V(0, 1, 0), pose.twist / 3))
  }
  // The clip looks down a little, as it hangs from a glider, so look where the road goes.
  turn('neck_01', about(right, -pose.nod / 2))
  turn('head', about(right, -pose.nod / 2))
  let off = 0
  ;['l', 'r'].forEach((side, i) => {
    const thigh = facing(`thigh_${side}`)
    off = Math.max(off, reach([`thigh_${side}`, `calf_${side}`, `foot_${side}`], pose.ankles[i], pose.knees[i]))
    // The front of the kameez lies over the thighs.
    const moved = facing(`thigh_${side}`).multiply(thigh.invert())
    turn(`skirt_f${side}`, new THREE.Quaternion().slerp(moved, 0.8))
    point(`foot_${side}`, `ball_${side}`, pose.toes)
    off = Math.max(off, reach([`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`], pose.wrists[i], pose.elbows[i]))
    point(`hand_${side}`, `middle_01_${side}`, pose.hold)
    // Palms down, so that the knuckles are level.
    const across = at(`index_01_${side}`).sub(at(`pinky_01_${side}`)).normalize()
    const along = at(`middle_01_${side}`).sub(at(`hand_${side}`)).normalize()
    const level = V(0, 1, 0).cross(along).normalize().multiplyScalar(side === 'l' ? -1 : 1)
    const angle = Math.atan2(along.dot(across.clone().cross(level)), across.dot(level))
    turn(`hand_${side}`, about(along, angle))
    const knuckles = at(`index_01_${side}`).sub(at(`pinky_01_${side}`)).normalize().multiplyScalar(side === 'l' ? 1 : -1)
    for (const finger of ['index', 'middle', 'ring', 'pinky']) {
      // Straighten each from the clip first, in line with the hand, and then close it.
      ;[0.75, 1.25, 0.9].forEach((bend, k) => {
        const [bone, next] = [`${finger}_0${k + 1}_${side}`, `${finger}_0${k + 2}_${side}`]
        const down = along.clone().applyAxisAngle(knuckles, -[0.75, 2.0, 2.9][k] * pose.grip)
        if (bones[next]) point(bone, next, down)
        else turn(bone, about(knuckles, -0.5 * bend * pose.grip))
      })
    }
  })
  const m = new THREE.Matrix4()
  out[name] = skeleton.bones.flatMap((bone, k) => {
    const e = m.multiplyMatrices(bone.matrixWorld, skeleton.boneInverses[k]).multiply(shut).elements
    return [0, 1, 2].flatMap((row) => [0, 1, 2, 3].map((c) => Number(e[c * 4 + row].toFixed(4))))
  })
  console.log(name, `${skeleton.bones.length} bones, at most ${(off * 1000).toFixed(0)} mm out;`,
    ['head', 'upperarm_l', 'lowerarm_l', 'middle_01_l', 'calf_l', 'ball_l'].map((it) => `${it} ${at(it).toArray().map((n) => n.toFixed(2)).join(' ')}`).join('; '))
}
await writeFile('public/models/riding.json', JSON.stringify(out))

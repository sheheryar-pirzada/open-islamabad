/**
 * Seat the people from public/models on a motorbike, by bending the joints of their "sit" clip until the hands and feet
 * are where they should be. Only the bones are kept, in public/models/riding.json, for the figures in crowd.glb, which
 * have the same ones. Used by src/riders.ts. Where the hands and feet go is in src/astride.ts.
 */
import { readFile, writeFile } from 'node:fs/promises'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { POSES, Seating } from '../src/astride.ts'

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

  const seating = new Seating(new Map(Object.entries(bones)))
  const off = seating.sit(pose)
  const m = new THREE.Matrix4()
  out[name] = skeleton.bones.flatMap((bone, k) => {
    const e = m.multiplyMatrices(bone.matrixWorld, skeleton.boneInverses[k]).multiply(shut).elements
    return [0, 1, 2].flatMap((row) => [0, 1, 2, 3].map((c) => Number(e[c * 4 + row].toFixed(4))))
  })
  console.log(name, `${skeleton.bones.length} bones, at most ${(off * 1000).toFixed(0)} mm out;`,
    ['head', 'upperarm_l', 'lowerarm_l', 'middle_01_l', 'calf_l', 'ball_l'].map((it) => `${it} ${seating.at(it).toArray().map((n) => n.toFixed(2)).join(' ')}`).join('; '))
}
await writeFile('public/models/riding.json', JSON.stringify(out))

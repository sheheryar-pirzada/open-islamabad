/**
 * Make the figures from tools/build_person.py small to download. As gltf-transform's own meshopt
 * command, but leaving the faces in order: src/avatar.ts draws runs of them, such as the hair below a hat.
 */
import { NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { quantize, resample, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const who = process.argv.slice(2)
await Promise.all((who.length ? who : ['man', 'woman']).map(async (name) => {
  const path = `public/models/${name}.glb`
  const document = await io.read(path)
  await document.transform(weld(), resample(), quantize({ quantizePosition: 16, quantizeNormal: 8, quantizeTexcoord: 13, quantizeColor: 8, quantizeWeight: 8, quantizationVolume: 'scene' }))
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  await io.write(path, document)
}))

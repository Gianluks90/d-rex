import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial'
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture'
import '@babylonjs/core/Engines/Extensions/engine.rawTexture'
import { Constants } from '@babylonjs/core/Engines/constants'
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer'
import '@babylonjs/core/Layers/effectLayerSceneComponent'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { CustomMaterial } from '@babylonjs/materials/custom/customMaterial';
import { SerializationHelper } from '@babylonjs/core/Misc/decorators'
import { deepCopy } from '../helpers'

// this is a monkey patch for cloning CustomMaterial in BabylonJS
CustomMaterial.prototype.clone = function (name)  {
  const th = this
  const result = SerializationHelper.Clone(() => new CustomMaterial(name, this.getScene()), this)

  result.name = name
  result.id = name  
  result.CustomParts.Fragment_Begin = th.CustomParts.Fragment_Begin
  result.CustomParts.Fragment_Definitions = th.CustomParts.Fragment_Definitions
  result.CustomParts.Fragment_MainBegin = th.CustomParts.Fragment_MainBegin
  result.CustomParts.Fragment_Custom_Diffuse = th.CustomParts.Fragment_Custom_Diffuse
  result.CustomParts.Fragment_Before_Lights = th.CustomParts.Fragment_Before_Lights
  result.CustomParts.Fragment_Before_Fog = th.CustomParts.Fragment_Before_Fog
  result.CustomParts.Fragment_Custom_Alpha = th.CustomParts.Fragment_Custom_Alpha
  result.CustomParts.Fragment_Before_FragColor = th.CustomParts.Fragment_Before_FragColor
  result.CustomParts.Vertex_Begin = th.CustomParts.Vertex_Begin
  result.CustomParts.Vertex_Definitions = th.CustomParts.Vertex_Definitions
  result.CustomParts.Vertex_MainBegin = th.CustomParts.Vertex_MainBegin
  result.CustomParts.Vertex_Before_PositionUpdated = th.CustomParts.Vertex_Before_PositionUpdated
  result.CustomParts.Vertex_Before_NormalUpdated = th.CustomParts.Vertex_Before_NormalUpdated
  result.CustomParts.Vertex_After_WorldPosComputed = th.CustomParts.Vertex_After_WorldPosComputed
  result.CustomParts.Vertex_MainEnd = th.CustomParts.Vertex_MainEnd 

  return result
}

class ThemeLoader {
  loadedThemes = {}
  themeData = {}
  constructor(options) {
    this.scene = options.scene
  }

  async loadStandardMaterial(options) {
    const {theme, material: matParams} = options
    //TODO: apply more matParams
    const diceMaterial = new StandardMaterial(theme, this.scene);

    // TODO: make these methods reusable getDiffuseTexture(matParams, material)
    if(matParams.diffuseTexture){
      diceMaterial.diffuseTexture = await this.getTexture('diffuse', options)
    }
    if(matParams.bumpTexture){
      diceMaterial.bumpTexture = await this.getTexture('bump', options)
    }
    if(matParams.specularTexture){
      diceMaterial.specularTexture = await this.getTexture('specular', options)
    }

    diceMaterial.allowShaderHotSwapping = false

    // other fun params for the future
    // diceMaterial.useAlphaFromDiffuseTexture
    // diceMaterial.useEmissiveAsIllumination
    // diceMaterial.opacityTexture
    // diceMaterial.emissiveTexture
    // diceMaterial.ambientTexture
    // diceMaterial.reflectionTexture
    // diceMaterial.refractionTexture
    // diceMaterial.lightmapTexture

  }

  // this will create two materials - one with light text and one with dark text, the underlying color can be changed by color instance buffers
  async loadColorMaterial(options) {
    const {theme, material: matParams} = options
    // create the custom color material with white/light numbers
    const diceMatLight = new CustomMaterial(theme+'_light',this.scene)
    // Other fun params for the future
    // diceMatLight.useEmissiveAsIllumination = true
    // diceMatLight.useAlphaFromDiffuseTexture = true
    // diceMatLight.ambientColor = Color3.White()
    // diceMatLight.ambientTexture = diceTexture
    // diceMatLight.emissiveTexture = diceTexture
    // diceMatLight.opacityTexture = diceTexture
    const opts = deepCopy(options)
    if(matParams.diffuseTexture && matParams.diffuseTexture.light){
      opts.material.diffuseTexture = options.material.diffuseTexture.light
      diceMatLight.diffuseTexture = await this.getTexture('diffuse', opts)
    }
    if(matParams.bumpTexture){
      diceMatLight.bumpTexture = await this.getTexture('bump', options)
    }
    if(matParams.specularTexture){
      diceMatLight.specularTexture = await this.getTexture('specular', options)
    }
  
    diceMatLight.allowShaderHotSwapping = false
  
    // the magic that allows for the material color to be changed on instances
    diceMatLight.Vertex_Definitions(`
      attribute vec3 customColor;
      varying vec3 vColor;
    `)
    .Vertex_MainEnd(`
      vColor = customColor;
    `)
    .Fragment_Definitions(`
      varying vec3 vColor;
    `)
    .Fragment_Custom_Diffuse(`
      baseColor.rgb = mix(vColor.rgb, baseColor.rgb, baseColor.a);
    `)

    diceMatLight.AddAttribute('customColor')
  
    // create the custom color material with black/dark numbers
    const diceMatDark = diceMatLight.clone(theme+'_dark')
    if(matParams.diffuseTexture && matParams.diffuseTexture.dark){
      opts.material.diffuseTexture = options.material.diffuseTexture.dark
      diceMatDark.diffuseTexture = await this.getTexture('diffuse', opts)
    }
    // this must be set again for some reason - does not clone
    diceMatDark.AddAttribute('customColor')
  }

  // tema con layout "a facce piatte": una coppia di materiali (numeri chiari/scuri) per OGNI tipo di dado,
  // perché ogni dado ha il proprio foglio di texture. Nome: `${theme}_${dieType}_light|dark`
  async loadLayoutMaterials(options) {
    const { theme, layoutTextures } = options
    for (const [dieType, variants] of Object.entries(layoutTextures)) {
      // se le due varianti sono la stessa immagine (temi dipinti) si crea una sola texture: metà memoria GPU
      const shared = variants.light === variants.dark ? await this.textureFromUrl(variants.light, `${theme}/${dieType}`) : null
      for (const variant of ['light', 'dark']) {
        const mat = new CustomMaterial(`${theme}_${dieType}_${variant}`, this.scene)
        mat.diffuseTexture = shared || await this.textureFromUrl(variants[variant], `${theme}/${dieType}`)
        mat.allowShaderHotSwapping = false
        mat.Vertex_Definitions(`
          attribute vec3 customColor;
          varying vec3 vColor;
        `)
        .Vertex_MainEnd(`
          vColor = customColor;
        `)
        .Fragment_Definitions(`
          varying vec3 vColor;
        `)
        .Fragment_Custom_Diffuse(`
          baseColor.rgb = mix(vColor.rgb, baseColor.rgb, baseColor.a);
        `)
        mat.AddAttribute('customColor')
      }
    }
  }

  // Ambiente da "studio fotografico" generato a codice (nessun file HDR): serve ai metalli e al vetro per avere qualcosa da riflettere.
  // Cielo sfumato + due softbox luminosi. Cubemap 64px con mipmap: la rugosità sceglie il livello di sfocatura.
  getStudioEnvironment() {
    if (this.studioEnv) return this.studioEnv
    const size = 64
    const dirs = [
      (u, v) => [1, -v, -u], (u, v) => [-1, -v, u],
      (u, v) => [u, 1, v], (u, v) => [u, -1, -v],
      (u, v) => [u, -v, 1], (u, v) => [-u, -v, -1],
    ]
    const boxes = [[0.7, 0.8, 0.4, 2.2], [-0.8, 0.5, -0.5, 1.4], [0.1, 0.2, -1, 0.9]].map(([x, y, z, k]) => {
      const l = Math.hypot(x, y, z)
      return [x / l, y / l, z / l, k]
    })
    const faces = dirs.map((dir) => {
      const data = new Uint8Array(size * size * 4)
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const [x, y, z] = dir(((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1)
        const l = Math.hypot(x, y, z), ny = y / l
        let c = ny > 0 ? 0.45 + 0.5 * ny : 0.45 + 0.35 * ny // più chiaro in alto, più scuro in basso
        for (const [bx, by, bz, k] of boxes) {
          const d = (x * bx + y * by + z * bz) / l
          if (d > 0.88) c += k * Math.min(1, (d - 0.88) / 0.05)
        }
        const o = (j * size + i) * 4
        data[o] = data[o + 1] = data[o + 2] = Math.min(255, Math.max(0, Math.round(c * 255)))
        data[o + 3] = 255
      }
      return data
    })
    this.studioEnv = new RawCubeTexture(this.scene, faces, size, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_UNSIGNED_BYTE, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE)
    return this.studioEnv
  }

  // alone luminoso attorno alle parti emissive (i numeri del neon). Un solo layer per scena.
  ensureGlow() {
    if (this.glowLayer) return
    try {
      this.glowLayer = new GlowLayer('drex-glow', this.scene, { mainTextureSamples: 2, blurKernelSize: 24 })
      this.glowLayer.intensity = 0.9
    } catch (e) { console.warn('GlowLayer not available', e) }
  }

  // tema "fisico": texture con il colore già dentro (vedi composeBaked) + PBR con trasparenza, metallo, rugosità, luminosità.
  // Un materiale per tipo di dado: `${theme}_${dieType}` (nessun suffisso colore: il colore è nella texture).
  async loadPbrLayoutMaterials(options) {
    const { theme, layoutTextures, material: m } = options
    const env = this.getStudioEnvironment()
    for (const [dieType, variants] of Object.entries(layoutTextures)) {
      const tex = await this.textureFromUrl(variants.light, `${theme}/${dieType}`)
      const mat = new PBRMaterial(`${theme}_${dieType}`, this.scene)
      mat.albedoTexture = tex
      mat.metallic = m.metallic
      mat.roughness = m.roughness
      mat.reflectionTexture = env
      // il neon riflette poco (altrimenti sembra vetro scuro); i metalli riflettono tutto
      mat.environmentIntensity = m.emissive > 0 ? 0.25 : 0.5 + 0.5 * m.metallic
      mat.allowShaderHotSwapping = false
      if (m.opacity < 1) {
        tex.hasAlpha = true
        mat.useAlphaFromAlbedoTexture = true // senza questo il PBR ignora la trasparenza della texture (era il bug: tutto opaco)
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
        mat.backFaceCulling = false      // si vedono anche le facce interne attraverso il vetro
        mat.separateCullingPass = true   // prima il retro poi il fronte: niente artefatti di ordinamento
        mat.useRadianceOverAlpha = true  // i riflessi non diventano trasparenti con il corpo
        mat.useSpecularOverAlpha = true
      }
      if (m.emissive > 0) {
        // senza emissiveColor bianco il PBR moltiplica per nero e non si accende nulla
        mat.emissiveColor = new Color3(1, 1, 1)
        mat.emissiveTexture = variants.glow ? await this.textureFromUrl(variants.glow, `${theme}/${dieType}/glow`) : tex
        mat.emissiveIntensity = m.emissive * 2
        this.ensureGlow()
      }
    }
  }

  textureFromUrl(url, label) {
    return new Promise((resolve, reject) => {
      const texture = new Texture(url, this.scene, undefined, true, undefined, () => resolve(texture), () => reject(`Unable to load texture '${label}'`))
      // filtro anisotropo: le facce viste di striscio restano nitide (il motore limita al massimo supportato dalla GPU)
      texture.anisotropicFilteringLevel = 8
    }).catch(error => console.error(error))
  }

  async getTexture(type, options){
    const {basePath, material: matParams, theme} = options
    let texture
    const level = type + 'Level'
    const textureKey = type + 'Texture'
    // const power = type + 'Power'
    try {        
      switch (type) {
        case "diffuse":
          texture = await this.importTextureAsync(`${basePath}/${matParams[textureKey]}`, theme)
          if(matParams[level]) {
            texture.level = matParams[level]
          }
          break;
        case "bump":
          texture = await this.importTextureAsync(`${basePath}/${matParams[textureKey]}`, theme)
          if(matParams[level]) {
            texture.level = matParams[level]
          }
          break;
        case "specular":    
            texture = await this.importTextureAsync(`${basePath}/${matParams[textureKey]}`, theme)
            if(matParams.specularPower){
              texture.specularPower = matParams.specularPower
            }
          break;
      
        default:
          throw new Error(`Texture type: ${type} is not supported`)
      }
    } catch (error) {
      console.error(error)
    }
    return texture
  }

  async importTextureAsync(url,theme) {
    return new Promise((resolve, reject) => {
      let fileName = url.match(/^(.*\/)(.*)$/)
      let texture = new Texture(
          url, // url: Nullable<string>
          this.scene, // sceneOrEngine: Nullable<Scene | ThinEngine>
          undefined, // noMipmapOrOptions?: boolean | ITextureCreationOptions
          true, // invertY?: boolean
          undefined, // samplingMode?: number
          () => resolve(texture), // onLoad?: Nullable<() => void>
          () => reject(`Unable to load texture '${fileName[2]}' for theme: '${theme}'. Check that your assetPath is configured correctly and that the files exist at path: '${fileName[1]}'`) // onError?: Nullable<(message?: string
        )
    }).catch(error => console.error(error))
  }

  async load(options){
    const { material } = options

    if(material.type === "pbr" && options.layoutTextures) {
      await this.loadPbrLayoutMaterials(options)
    }
    else if(material.type === "color" && options.layoutTextures) {
      await this.loadLayoutMaterials(options)
    }
    else if(material.type === "color") {
      await this.loadColorMaterial(options)
    } 
    else if (material.type === "standard") {
      await this.loadStandardMaterial(options)
    } 
    //TODO: more material options
    // else if (material.type === "semiTransparent") {
    //   await this.loadSemiTransparentMaterial(options)
    // }
    else {
      console.error(`Material type: ${material.type} not supported`)
    }
  }
}


export default ThemeLoader
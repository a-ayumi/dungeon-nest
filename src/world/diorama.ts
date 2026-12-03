import * as THREE from 'three'
import { toonU } from './psx'

/**
 * PULSAR の「ピクセル・ジオラマ」表現を引き継ぎつつ、
 * 360° 自由回転・仰角切替（横からのアリの巣断面〜ななめ見下ろし）と
 * 画面のアスペクト比対応（短辺基準の低解像度ピクセル描画）を加えたレンダラー。
 */
const DIST = 64
const SUN_ELEV = THREE.MathUtils.degToRad(56)
const SUN_GAIN = 1.85
const HEMI_GAIN = 0.88

export interface DioramaFrame {
  dt: number
  time: number
  focus: THREE.Vector3
  span: number
  shadows: boolean
  shadowRes: number
  sky: [string, string]
  night: number
  haze: string
}

export class DioramaLook {
  readonly sub = new THREE.Vector2()
  readonly cam: THREE.OrthographicCamera
  private rt: THREE.WebGLRenderTarget
  readonly post: THREE.ShaderMaterial
  private readonly postScene = new THREE.Scene()
  private readonly postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  readonly dir = new THREE.Vector3()
  readonly right = new THREE.Vector3()
  readonly up = new THREE.Vector3()
  private shadowT = 0

  /** 画面の半分の高さ（ワールド単位） */
  half = 11.5
  /** 低解像度レンダリングのサイズ（短辺 320px 基準） */
  resW = 320
  resH = 320

  /** カメラ方位角（ラジアン・自由回転）と仰角（ラジアン・0.12〜0.92） */
  azimuth = Math.PI / 4
  elevation = THREE.MathUtils.degToRad(26)

  constructor() {
    const h = this.half
    this.cam = new THREE.OrthographicCamera(-h, h, h, -h, 1, DIST * 2.6)
    this.rt = this.makeRT(this.resW, this.resH)
    this.post = makeDioramaPost(this.rt.texture, this.rt.depthTexture!, this.resW, this.resH)
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post))
    this.updateDir()
  }

  private makeRT(w: number, h: number) {
    return new THREE.WebGLRenderTarget(w, h, {
      magFilter: THREE.NearestFilter,
      minFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(w, h),
    })
  }

  /** 表示キャンバスのアスペクト比に合わせて低解像度 RT を作り直す（短辺 320px・ドットは正方形） */
  resize(viewW: number, viewH: number) {
    const aspect = Math.max(0.45, Math.min(2.4, viewW / Math.max(1, viewH)))
    const base = 320
    const nw = aspect >= 1 ? Math.round(base * aspect) : base
    const nh = aspect >= 1 ? base : Math.round(base / aspect)
    if (nw === this.resW && nh === this.resH) return
    this.resW = nw
    this.resH = nh
    this.rt.dispose()
    this.rt = this.makeRT(nw, nh)
    this.post.uniforms.tScene.value = this.rt.texture
    this.post.uniforms.tDepth.value = this.rt.depthTexture
    this.post.uniforms.res.value.set(nw, nh)
  }

  setAngles(azimuthRad: number, elevationRad: number) {
    this.azimuth = azimuthRad
    this.elevation = THREE.MathUtils.clamp(elevationRad, THREE.MathUtils.degToRad(6), THREE.MathUtils.degToRad(56))
    this.updateDir()
  }

  private updateDir() {
    const c = Math.cos(this.elevation)
    this.dir.set(Math.sin(this.azimuth) * c, Math.sin(this.elevation), Math.cos(this.azimuth) * c).normalize()
    this.cam.position.copy(this.dir).multiplyScalar(DIST)
    this.cam.lookAt(0, 0, 0)
    this.cam.updateMatrixWorld()
    this.right.setFromMatrixColumn(this.cam.matrixWorld, 0)
    this.up.setFromMatrixColumn(this.cam.matrixWorld, 1)
  }

  /** 注目点へカメラを向ける（スマホ縦長でも PC 横長でも全体が綺麗に収まるよう幅・高さの両方を保証） */
  aim(target: THREE.Vector3, zoom: number) {
    const aspect = this.resW / Math.max(1, this.resH)
    // 横幅は最低 15.8 マス（半径 7.9）を保証し、縦長スマホで左右が見切れないようにする
    const minHalfByWidth = 8.1 / Math.max(0.38, aspect)
    const baseHalf = Math.max(this.half, minHalfByWidth)
    const h = baseHalf * zoom
    const w = h * aspect
    if (this.cam.top !== h || this.cam.right !== w) {
      this.cam.left = -w
      this.cam.right = w
      this.cam.top = h
      this.cam.bottom = -h
      this.cam.updateProjectionMatrix()
    }
    const px = (2 * h) / this.resH
    const tr = target.dot(this.right) / px
    const tu = target.dot(this.up) / px
    const r = Math.round(tr) * px
    const u = Math.round(tu) * px
    this.sub.set(tr - Math.round(tr), tu - Math.round(tu))
    const f = target.dot(this.dir)
    const t = new THREE.Vector3()
      .addScaledVector(this.right, r)
      .addScaledVector(this.up, u)
      .addScaledVector(this.dir, f)
    this.cam.position.copy(t).addScaledVector(this.dir, DIST)
    this.cam.lookAt(t)
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    sun: THREE.DirectionalLight,
    hemi: THREE.HemisphereLight,
    opt: DioramaFrame,
  ) {
    if ((this.shadowT -= opt.dt) <= 0) {
      this.shadowT = 0.5
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        const mat = m.material as THREE.Material
        const solid =
          !Array.isArray(mat) &&
          !mat.transparent &&
          !(mat as THREE.MeshBasicMaterial).isMeshBasicMaterial &&
          !m.userData.noShadow
        m.castShadow = solid && opt.shadows
        m.receiveShadow = solid || Array.isArray(mat)
      })
    }

    const sunPos = sun.position.clone()
    const sunTarget = sun.target.position.clone()
    const cast = sun.castShadow
    // 太陽は画面の左上・少し奥から（カメラを回しても常に気持ちよい立体影が落ちる）
    const flat = new THREE.Vector3(this.dir.x, 0, this.dir.z).normalize()
    const sd = this.right.clone().multiplyScalar(-1).addScaledVector(flat, -0.35).setY(0)
    sd.normalize().multiplyScalar(Math.cos(SUN_ELEV)).setY(Math.sin(SUN_ELEV))
    sun.target.position.copy(opt.focus)
    sun.position.copy(opt.focus).addScaledVector(sd, 42)
    sun.target.updateMatrixWorld()
    sun.castShadow = opt.shadows
    const s = sun.shadow
    const span = opt.span
    s.camera.left = -span
    s.camera.right = span
    s.camera.top = span
    s.camera.bottom = -span
    s.camera.near = 1
    s.camera.far = 95
    s.camera.updateProjectionMatrix()
    s.bias = -0.0008
    s.normalBias = 0.03
    if (s.mapSize.x !== opt.shadowRes) {
      s.mapSize.set(opt.shadowRes, opt.shadowRes)
      s.map?.dispose()
      s.map = null
    }

    const sunI = sun.intensity
    const hemiI = hemi.intensity
    sun.intensity = sunI * SUN_GAIN
    hemi.intensity = hemiI * HEMI_GAIN
    toonU.uToon.value = 1
    toonU.uGrain.value = 0
    toonU.uPat.value = 1
    toonU.uSunLum.value = Math.max(0.05, sun.intensity * (sun.color.r * 0.3 + sun.color.g * 0.59 + sun.color.b * 0.11))

    renderer.setClearColor('#000000', 1)
    renderer.setRenderTarget(this.rt)
    renderer.clear()
    renderer.render(scene, this.cam)

    const u = this.post.uniforms
    u.skyTop.value.set(opt.sky[0])
    u.skyBot.value.set(opt.sky[1])
    u.night.value = opt.night
    u.haze.value.set(opt.haze)
    u.time.value = opt.time
    u.sub.value.copy(this.sub)

    renderer.setRenderTarget(null)
    renderer.render(this.postScene, this.postCam)

    toonU.uToon.value = 0
    toonU.uPat.value = 0
    sun.intensity = sunI
    hemi.intensity = hemiI
    sun.position.copy(sunPos)
    sun.target.position.copy(sunTarget)
    sun.target.updateMatrixWorld()
    sun.castShadow = cast
  }

  dispose() {
    this.rt.dispose()
    this.post.dispose()
  }
}

function makeDioramaPost(scene: THREE.Texture, depth: THREE.DepthTexture, w: number, h: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: scene },
      tDepth: { value: depth },
      res: { value: new THREE.Vector2(w, h) },
      skyTop: { value: new THREE.Color() },
      skyBot: { value: new THREE.Color() },
      haze: { value: new THREE.Color() },
      night: { value: 0 },
      time: { value: 0 },
      sub: { value: new THREE.Vector2() },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene; uniform sampler2D tDepth;
      uniform vec2 res; uniform vec2 sub; uniform vec3 skyTop; uniform vec3 skyBot; uniform vec3 haze;
      uniform float night; uniform float time;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      vec3 toSRGB(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
      vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
      vec2 uv;
      float D(vec2 o) { return texture2D(tDepth, uv + o / res).x; }
      void main() {
        uv = vUv + sub / res;
        vec2 px = floor(vUv * res + sub);
        float d = D(vec2(0.0));
        vec3 c;
        if (d >= 0.9999) {
          // 空〜地底の背景グラデーション（上は PULSAR のあたたかい空、下は地中の落ち着いた闇）
          vec3 top = mix(skyTop, vec3(0.06, 0.07, 0.16), night * 0.85);
          vec3 bot = mix(skyBot, vec3(0.11, 0.09, 0.14), night * 0.7);
          c = mix(bot, top, smoothstep(0.0, 1.0, vUv.y));
          float st = step(0.996, hash(px)) * night * (0.6 + 0.4 * sin(time * 2.0 + hash(px * 1.7) * 30.0));
          c += vec3(st);
        } else {
          c = toSRGB(texture2D(tScene, uv).rgb);
          float e = 0.0035;
          float n = min(min(D(vec2(1.0, 0.0)), D(vec2(-1.0, 0.0))), min(D(vec2(0.0, 1.0)), D(vec2(0.0, -1.0))));
          float crease = abs(D(vec2(1.0, 0.0)) + D(vec2(-1.0, 0.0)) - 2.0 * d) + abs(D(vec2(0.0, 1.0)) + D(vec2(0.0, -1.0)) - 2.0 * d);
          if (n < d - e) c = mix(c * 0.35, vec3(0.17, 0.11, 0.08), 0.55);
          else if (crease > e * 0.22) c = mix(c, c * vec3(0.55, 0.47, 0.42), 0.75);
          else if (D(vec2(-1.0, 1.0)) > d + e) c = c * 1.07 + vec3(0.03, 0.02, 0.0);
          float fz = smoothstep(0.52, 0.78, d);
          c = mix(c, mix(haze, skyBot, 0.35), fz * 0.25);
        }
        // PULSAR の「あたたかい村」色調整
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(vec3(l), c, 0.74);
        float gr = clamp((c.g - max(c.r, c.b)) * 3.0, 0.0, 1.0);
        c = mix(c, c * vec3(1.08, 0.9, 0.78), gr * 0.55);
        c = mix(c, c * vec3(0.9, 0.84, 0.82) + vec3(0.02, 0.012, 0.0), smoothstep(0.42, 0.08, l) * 0.65);
        c = mix(c, c * vec3(1.05, 1.0, 0.88), smoothstep(0.55, 0.95, l) * 0.58);
        c = mix(vec3(0.28, 0.25, 0.22), c, 0.88) * vec3(0.97, 0.95, 0.9);
        c = mix(c, c * vec3(0.55, 0.62, 0.95), night * 0.45);
        // 16 段減色（網点なし）
        float L = 16.0;
        c *= 1.045;
        c = floor(clamp(c, 0.0, 1.0) * L + 0.5) / L;
        // 画面へ直接描く仕上げシェーダー：toSRGB 済みの色をそのまま出力（二重ガンマ防止）
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
}

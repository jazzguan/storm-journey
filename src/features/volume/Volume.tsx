// M7 三维湿度体：真实 ERA5 RH 体（37 层）光线步进体绘制。
// 传递函数（不透明度/颜色随 RH）、步长、阈值窗、最大强度投影(MIP)、水平切片。
// 垂直轴按气压（非等距，对数压力映射），地下层 NaN→透明。合成测试体见 test_volumes。
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useStore } from '../../app/store'
import { loadFieldManifest, loadFieldTimestep, type FieldManifest } from '../../data/fields'
import { useSize } from '../../components/ui'

const VERT = /* glsl */ `
varying vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
const FRAG = /* glsl */ `
precision highp float;
precision highp sampler3D;
varying vec3 vLocal;
uniform sampler3D uTex;
uniform vec3 uCamLocal;
uniform float uOpacity;
uniform float uStep;
uniform float uLow;
uniform float uHigh;
uniform float uMIP;
uniform float uSlice;   // 0..1 保留 z <= uSlice 的部分（1=全部）
uniform vec3 uDims;    // 纹理尺寸

vec2 boxHit(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (-0.5 - ro) * inv;
  vec3 t1 = (0.5 - ro) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float tn = max(max(tmin.x, tmin.y), tmin.z);
  float tf = min(min(tmax.x, tmax.y), tmax.z);
  return vec2(tn, tf);
}
vec3 tfColor(float rh) {
  // 干(暖褐,透明) → 湿(青蓝,不透明)
  vec3 c1 = vec3(0.35, 0.28, 0.20);
  vec3 c2 = vec3(0.20, 0.55, 0.60);
  vec3 c3 = vec3(0.55, 0.85, 1.00);
  float t = clamp((rh - uLow) / max(1.0, uHigh - uLow), 0.0, 1.0);
  return t < 0.5 ? mix(c1, c2, t * 2.0) : mix(c2, c3, (t - 0.5) * 2.0);
}
void main() {
  vec3 ro = uCamLocal;
  vec3 rd = normalize(vLocal - ro);
  vec2 hit = boxHit(ro, rd);
  if (hit.y < max(hit.x, 0.0)) discard;
  float tn = max(hit.x, 0.0);
  float tf = hit.y;
  vec4 acc = vec4(0.0);
  float maxv = 0.0;
  float step = uStep;
  for (int i = 0; i < 512; i++) {
    float t = tn + float(i) * step;
    if (t > tf || acc.a > 0.98) break;
    vec3 p = ro + rd * t;
    if (p.z > uSlice - 0.5) continue;
    vec3 uvw = p + 0.5;
    float rh = texture(uTex, uvw).r * 100.0;
    if (rh < uLow || rh > 100.0) continue;
    float a = clamp((rh - uLow) / max(1.0, uHigh - uLow), 0.0, 1.0);
    a = a * a * uOpacity * step * 14.0;
    vec3 col = tfColor(rh);
    if (uMIP > 0.5) {
      maxv = max(maxv, rh);
    } else {
      acc.rgb += (1.0 - acc.a) * a * col;
      acc.a += (1.0 - acc.a) * a;
    }
  }
  if (uMIP > 0.5) {
    if (maxv <= 0.0) discard;
    float t = clamp((maxv - uLow) / max(1.0, uHigh - uLow), 0.0, 1.0);
    gl_FragColor = vec4(tfColor(maxv), 0.25 + t * 0.7);
  } else {
    if (acc.a < 0.01) discard;
    gl_FragColor = acc;
  }
}
`

export function Volume() {
  const { state } = useStore()
  const [man, setMan] = useState<FieldManifest | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [opacity, setOpacity] = useState(1.0)
  const [step, setStep] = useState(0.012)
  const [low, setLow] = useState(60)
  const [high, setHigh] = useState(100)
  const [mip, setMip] = useState(false)
  const [slice, setSlice] = useState(1.0)
  const mount = useRef<HTMLDivElement>(null)
  const [ref, size] = useSize<HTMLDivElement>()
  const three = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; mat: THREE.ShaderMaterial; tex: THREE.Data3DTexture | null; raf: number; render: () => void } | null>(null)

  useEffect(() => { loadFieldManifest().then(setMan).catch((e) => setErr(String(e))) }, [])

  const tag = man?.timesteps[state.field.timestep]?.tag ?? man?.timesteps[0]?.tag

  // 初始化 three
  useEffect(() => {
    const el = mount.current
    if (!el) return
    const W = el.clientWidth || 600
    const H = 460
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setSize(W, H)
    // 体绘制是逐像素光线步进，像素比对填充率影响最大；上限 1.5 兼顾清晰度与流畅度
    renderer.setPixelRatio(Math.min(1.5, devicePixelRatio))
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, W / H, 0.01, 100)
    camera.position.set(1.4, 1.0, 1.6)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.target.set(0, 0, 0)

    const geo = new THREE.BoxGeometry(1, 1, 1)
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTex: { value: null },
        uCamLocal: { value: new THREE.Vector3() },
        uOpacity: { value: opacity },
        uStep: { value: step },
        uLow: { value: low },
        uHigh: { value: high },
        uMIP: { value: 0 },
        uSlice: { value: slice },
        uDims: { value: new THREE.Vector3(129, 153, 37) },
      },
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.scale.set(1.3, 1.0, 0.7) // lon×lat×pressure 视觉比例
    scene.add(mesh)
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x4fd1e8, transparent: true, opacity: 0.3 }))
    edges.scale.copy(mesh.scale)
    scene.add(edges)

    const inv = new THREE.Matrix4()
    const camLocal = new THREE.Vector3()
    const render = () => {
      inv.copy(mesh.matrixWorld).invert()
      camLocal.copy(camera.position).applyMatrix4(inv)
      mat.uniforms.uCamLocal.value.copy(camLocal)
      renderer.render(scene, camera)
    }
    // 减少动态效果：关闭阻尼、按需渲染（交互/参数变化时才绘制），避免空闲持续占用 GPU
    const reduce = document.documentElement.classList.contains('reduce-motion')
    controls.enableDamping = !reduce
    let raf = 0
    if (reduce) {
      controls.addEventListener('change', render)
      render()
    } else {
      const loop = () => {
        controls.update()
        render()
        raf = requestAnimationFrame(loop)
      }
      loop()
    }
    three.current = { renderer, scene, camera, controls, mat, tex: null, raf, render }
    return () => {
      cancelAnimationFrame(three.current!.raf)
      controls.removeEventListener('change', render)
      controls.dispose()
      renderer.dispose()
      el.removeChild(renderer.domElement)
      three.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 加载体数据
  useEffect(() => {
    if (!man || !tag || !three.current) return
    let cancelled = false
    loadFieldTimestep(man, tag).then((data) => {
      if (cancelled || !three.current) return
      const { nlat, nlon, nlevel } = man.shape
      const rh = data.rh
      // 重排为 x=lon, y=lat(翻转使南在下), z=level(翻转使1000在下)
      const arr = new Float32Array(nlon * nlat * nlevel)
      for (let z = 0; z < nlevel; z++) {
        const zl = nlevel - 1 - z // 1000hPa 在 z=0
        for (let y = 0; y < nlat; y++) {
          const yl = nlat - 1 - y // 南在下
          for (let x = 0; x < nlon; x++) {
            const v = rh[zl * nlat * nlon + yl * nlon + x]
            arr[(z * nlat + y) * nlon + x] = Number.isNaN(v) ? 0 : Math.min(1, v / 100)
          }
        }
      }
      const tex = new THREE.Data3DTexture(arr, nlon, nlat, nlevel)
      tex.format = THREE.RedFormat
      tex.type = THREE.FloatType
      tex.minFilter = THREE.LinearFilter
      tex.magFilter = THREE.LinearFilter
      tex.unpackAlignment = 1
      tex.needsUpdate = true
      three.current.mat.uniforms.uTex.value = tex
      three.current.tex = tex
      three.current.render()
    }).catch((e) => setErr(String(e)))
    return () => { cancelled = true }
  }, [man, tag])

  // 参数同步
  useEffect(() => {
    const t = three.current
    if (!t) return
    t.mat.uniforms.uOpacity.value = opacity
    t.mat.uniforms.uStep.value = step
    t.mat.uniforms.uLow.value = low
    t.mat.uniforms.uHigh.value = high
    t.mat.uniforms.uMIP.value = mip ? 1 : 0
    t.mat.uniforms.uSlice.value = slice
    t.render()
  }, [opacity, step, low, high, mip, slice])

  // 尺寸
  useEffect(() => {
    const t = three.current
    if (!t || !size.w) return
    t.renderer.setSize(size.w, 460)
    t.camera.aspect = size.w / 460
    t.camera.updateProjectionMatrix()
    t.render()
  }, [size.w])

  const ts = man?.timesteps[state.field.timestep]

  return (
    <div className="volume">
      <div className="mv-head">
        <div>
          <h3>三维湿度体 <span className="mv-en">VOLUME RAY-MARCHING</span></h3>
          <p className="mv-sub">真实 ERA5 相对湿度体（37 层，垂直轴按气压）。拖动旋转，滚轮缩放。调节阈值窗突出高湿核心；MIP 为最大强度投影；切片切除上层。地下层透明。</p>
        </div>
      </div>
      {err && <p className="mv-note" style={{ color: 'var(--danger)' }}>{err}</p>}
      <div className="vol-grid">
        <div ref={ref} className="vol-canvas"><div ref={mount} style={{ width: '100%', height: 460 }} /></div>
        <div className="vol-side">
          <h4>传递函数与采样</h4>
          <label className="vol-ctrl"><span>不透明度 {opacity.toFixed(2)}</span><input type="range" min={0.1} max={3} step={0.05} value={opacity} onChange={(e) => setOpacity(+e.target.value)} /></label>
          <label className="vol-ctrl"><span>步长 {step.toFixed(3)}（越小越精细）</span><input type="range" min={0.004} max={0.03} step={0.001} value={step} onChange={(e) => setStep(+e.target.value)} /></label>
          <label className="vol-ctrl"><span>湿度下限 {low}%</span><input type="range" min={0} max={95} value={low} onChange={(e) => setLow(+e.target.value)} /></label>
          <label className="vol-ctrl"><span>湿度上限 {high}%</span><input type="range" min={60} max={100} value={high} onChange={(e) => setHigh(+e.target.value)} /></label>
          <label className="vol-ctrl"><span>水平切片 {Math.round(slice * 100)}%</span><input type="range" min={0.1} max={1} step={0.02} value={slice} onChange={(e) => setSlice(+e.target.value)} /></label>
          <label className="vol-ctrl atlas-check"><input type="checkbox" checked={mip} onChange={(e) => setMip(e.target.checked)} /><span>最大强度投影 MIP</span></label>
          {ts && <p className="mv-note">时次 {ts.time.replace('T', ' ').replace(':00:00Z', ' UTC')} · RH 范围 {ts.rhRange[0].toFixed(0)}–{ts.rhRange[1].toFixed(0)}%</p>}
          <p className="mv-note">体数据为真实 ERA5（q/T/p 推导 RH）。算法验证用合成测试体见 evidence/fields_validation.json。</p>
        </div>
      </div>
    </div>
  )
}
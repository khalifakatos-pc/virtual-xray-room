# Virtual X-Ray Room (غرفة الأشعة الافتراضية) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a responsive, Arabic-first 3D virtual digital radiography (DR) X-ray room web application running offline-capable on desktop computers and mobile phones, featuring real-time polychromatic Beer-Lambert radiograph simulation, an interactive X-ray tube cutaway, a physics & exposure lab, and 5 graded clinical scenarios.

**Architecture:** Pure client-side Vite + React + TypeScript SPA with decoupled modules: `src/physics/` (NIST DB 126 attenuation tables, Kramers + tungsten K-line spectrum, parametric 3D multi-material CSG phantoms, divergent-ray Beer-Lambert renderer with WebGL2 acceleration + CPU/Worker fallback, dosimetry, scenario rubrics), `src/scene/` (imperative Three.js controllers for the 3D DR room with direct tube dragging and the 3D X-ray tube cutaway), `src/store/` (Zustand state), `src/i18n/` (AR/EN dictionaries), and `src/components/` (desktop split layout + mobile swipeable bottom sheet + diagnostic radiograph viewer + SVG physics plots).

**Tech Stack:** Vite 6, React 19 (or 18), TypeScript (strict), Tailwind CSS v4 (logical RTL utilities), Three.js, Zustand, Lucide React, `@fontsource/ibm-plex-sans-arabic` (bundled locally), Vitest (unit tests).

**Spec:** [2026-12-30-virtual-xray-room-design.md](../specs/2026-12-30-virtual-xray-room-design.md)

## Global Constraints

- Runs completely client-side in latest Chrome, Edge, Safari (iOS), Firefox — zero backend server, zero logins, zero runtime external CDN fetches (bundle fonts locally).
- Vite `base: './'` so `dist/` deploys cleanly on root domains, GitHub Pages subpaths, and plain `http://` local classroom Wi-Fi. Service Worker registers ONLY on `https:`, `localhost`, or `127.0.0.1` and swallows errors silently on plain HTTP LAN.
- Arabic-first RTL UI (`dir="rtl"`) with instant AR/EN toggle and properly isolated LTR technical units/numbers (`kVp`, `mAs`, `SID`, `OID`, `DAP`, `EI`, `mGy`, `cm`, `°`).
- Desktop (`>= 1024px`) 60/40 split; Mobile (`< 1024px`) full-bleed 3D viewport above a tabbed swipeable bottom sheet with zero horizontal overflow down to `360px`.
- Performance targets: 3D room 60 fps desktop / `>= 30` fps mid-range mobile (`devicePixelRatio` capped at `2`); X-ray preview (`256×256`) `< 150 ms` desktop / `< 400 ms` mobile, crisp capture (`512×512`) on release / Expose.
- Dual tone-mapping modes: `fixed` (Educational Fixed Window, default) and `dr-auto` (Real DR Auto-Window toggle).
- Dual focal-spot blur scale modes: `educational` (`×3.5`, clearly badged default) and `physical` (`×1.0`).
- Scientific transparency: clearly label dose estimates as educational estimates and disclose the subtle procedural lung/bone detail layer and `×3.5` blur option in the Info/Disclaimer modal.

## Review Focus

1. **`OID >= SID` or extreme short `SID` (`70 cm`) with high `OID` (`40 cm`):** `SOD = SID - OID` must never reach `<= 0` or produce `NaN`/`Infinity` in magnification, unsharpness, or ray projection (clamped in store `oidCm <= sidCm - 15` and guarded in `dosimetry.ts` and ray casting).
2. **Tube aimed completely off-detector (`offset ±25 cm`, dual-axis angle `±45° / ±25°`):** Must render clean unexposed Cone-Cut borders and compute accurate `coneCutRatio` without divide-by-zero when valid anatomy pixel count is zero in `dr-auto` mode.
3. **WebGL2 unavailable or float-shader compilation failure (older phones / restricted GPUs):** Renderer must silently fall back to the pure TypeScript `raycastEngine.ts` (via Web Worker when available, or synchronous slice) with zero blank canvases or unhandled rejections.
4. **Mixed RTL/LTR bidi signs and units on `360px` phone screens:** Labels containing `-15°`, `120 kVp`, `3.2 µGy·m²` must render in LTR reading order without overflowing or clipping horizontally.
5. **Service Worker registration on plain HTTP classroom Wi-Fi:** Must guard registration behind secure context (`https:` or `localhost`/`127.0.0.1`) so LAN testing logs zero console errors.

---

### Task 1: Project Scaffolding, Shared Types, I18n & Zustand Store

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `index.html`, `src/index.css`
- Create: `public/manifest.webmanifest`, `public/sw.js`
- Create: `src/types/lab.ts`
- Create: `src/i18n/ar.ts`, `src/i18n/en.ts`, `src/i18n/index.ts`
- Create: `src/store/useLabStore.ts`
- Create: `src/utils/registerSW.ts`
- Create: `src/utils/audio.ts`
- Test: `tests/store-and-i18n.test.ts`

**Interfaces:**
- Produces in `src/types/lab.ts`:
  - `StationId = 'table' | 'bucky'`
  - `ExamId = 'chest' | 'hand' | 'knee' | 'skull' | 'stepWedge'`
  - `ProjectionId = 'PA' | 'AP' | 'LAT'`
  - `GridOption = 'off' | '8:1' | '12:1'`
  - `FocalSpotId = 'small' | 'large'`
  - `DisplayMode = 'fixed' | 'dr-auto'`
  - `BlurScaleMode = 'educational' | 'physical'`
  - `Language = 'ar' | 'en'`
  - `LabMode = 'room' | 'tube' | 'physics' | 'scenarios'`
  - `DragMode = 'orbit' | 'tube'`
  - `CameraPreset = 'room' | 'beamEye' | 'console' | 'side'`
  - `TubePartId` (10 parts: `'cathode' | 'focusingCup' | 'electronBeam' | 'anode' | 'stator' | 'focalTrack' | 'envelope' | 'housing' | 'windowFilter' | 'collimator'`)
  - `MachineParams` (`station`, `exam`, `projection`, `kvp`, `mas`, `sidCm`, `oidCm`, `offsetXCm`, `offsetYCm`, `angleCCDeg`, `angleMLDeg`, `collimationWCm`, `collimationHCm`, `addedFilterMm`, `grid`, `focalSpot`, `blurScale`, `displayMode`, `implantEnabled`, `ghostOverlay`, `proceduralDetail`)
  - `CaptureSlot` (`id`, `label`, `params`, `metrics`, `width`, `height`, `normalized`: `Float32Array`, `rawDose`: `Float32Array`, `saturatedMask`: `Uint8Array`, `starvedMask`: `Uint8Array`, `windowWidth`, `windowLevel`, `inverted`, `timestamp`)
  - `DoseMetrics`, `ScenarioDefinition`, `ScenarioCriterionResult`, `ScenarioEvaluation`
- Produces in `src/store/useLabStore.ts`:
  - `EXAM_PROJECTIONS: Record<ExamId, ProjectionId[]>`
  - `EXAM_DEFAULTS: Record<ExamId, Partial<MachineParams>>`
  - `clampMachineParams(params: MachineParams): MachineParams`
  - `useLabStore` hook exposing state + `updateParams`, `setExam`, `setProjection`, `setStation`, `autoCenterTube`, `resetExam`, `setMode`, `setLanguage`, `toggleProjectorMode`, `toggleAudio`, `setDragMode`, `setCameraPreset`, `setSelectedTubePart`, `addCapture`, `setCompareSlots`, `setActiveSlot`, `updateSlotWindow`, `toggleSlotInvert`, `setActiveScenario`.
- Produces in `src/i18n/index.ts`: `getDictionary(lang: Language): TranslationDict`, `ar`, `en`.
- Produces in `src/utils/registerSW.ts`: `shouldRegisterServiceWorker(loc: { protocol: string; hostname: string }): boolean` and `registerServiceWorker()`.

- [ ] **Step 1: Initialize git repo and scaffold Vite + React + TS + Tailwind + dependencies**
  Run `git init` (if `.git` missing) and install `react`, `react-dom`, `three`, `zustand`, `lucide-react`, `@fontsource/ibm-plex-sans-arabic`, plus devDeps `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`, `tailwindcss`, `typescript`, `@types/react`, `@types/react-dom`, `@types/three`, `vitest`, `jsdom`. Create `vite.config.ts` with `base: './'`, `tsconfig.json`, `tsconfig.app.json`, `index.html`, `src/index.css`, `public/manifest.webmanifest`, `public/sw.js`.

- [ ] **Step 2: Write the failing test `tests/store-and-i18n.test.ts`**
  Assert:
  - `clampMachineParams` clamps `kvp` to `[40, 150]`, `mas` to `[0.5, 400]`, `sidCm` to `[70, 200]`, `oidCm` to `[0, Math.min(40, sidCm - 15)]`, `angleCCDeg` to `[-45, 45]`, `angleMLDeg` to `[-25, 25]`, `offsetXCm`/`offsetYCm` to `[-25, 25]`, `collimationWCm`/`HCm` to `[5, 43]`, `addedFilterMm` to `[1, 6]`.
  - Passing `sidCm = 70, oidCm = 65` clamps `oidCm` to `40`, keeping `sidCm - oidCm >= 30 >= 15` (and if `oidCm` is passed directly to `dosimetry.ts` with `oidCm >= sidCm`, `sodCm` is guarded by `Math.max(5, sidCm - oidCm)`).
  - `EXAM_PROJECTIONS.hand` allows only `['PA']`; calling `setProjection('LAT')` on `hand` keeps `'PA'`.
  - `setExam('chest')` switches to `'bucky'` with `sidCm: 180` and `projection: 'PA'`; `setExam('hand')` switches to `'table'` with `sidCm: 100`.
  - `Object.keys(ar)` deep-matches `Object.keys(en)` identically (zero missing translations).
  - `shouldRegisterServiceWorker` returns `true` for `https://example.github.io`, `http://localhost`, `http://127.0.0.1` and `false` for `http://192.168.1.10`.
  - `addCapture` keeps at most 4 slots (FIFO drop oldest).

- [ ] **Step 3: Run test to verify it fails**
  Run: `npx vitest run tests/store-and-i18n.test.ts`
  Expected: FAIL (modules not created yet).

- [ ] **Step 4: Implement `src/types/lab.ts`, `src/i18n/{ar,en,index}.ts`, `src/store/useLabStore.ts`, `src/utils/registerSW.ts`, `src/utils/audio.ts`**
  Include realistic clinical defaults for all 5 exams and full Arabic/English bilingual medical copy (including all 10 tube cutaway part explanations, 5 scenario prompts/criteria labels, disclaimer copy disclosing `×3.5` blur scale, procedural detail layer, and educational dose estimates).

- [ ] **Step 5: Run test to verify it passes**
  Run: `npx vitest run tests/store-and-i18n.test.ts`
  Expected: PASS.

- [ ] **Step 6: Commit**
  ```bash
  git add -A
  git commit -m "chore: scaffold app, types, bilingual i18n, and Zustand store"
  ```

---

### Task 2: Physics Core — NIST Materials, Spectrum & Dosimetry

**Files:**
- Create: `src/physics/materials.ts`
- Create: `src/physics/spectrum.ts`
- Create: `src/physics/dosimetry.ts`
- Test: `tests/physics-core.test.ts`

**Interfaces:**
- Consumes: `MachineParams`, `DoseMetrics` from `src/types/lab.ts`.
- Produces in `src/physics/materials.ts`:
  - `MaterialId = 'air' | 'lung' | 'adipose' | 'softTissue' | 'bone' | 'aluminum' | 'titanium' | 'iodine' | 'barium' | 'lead'`
  - `MATERIALS: Record<MaterialId, MaterialSpec>` (with `id`, `densityGcm3`, `energiesKeV`, `muOverRho`, `colorHex`)
  - `getMassAttenuation(id: MaterialId, energyKeV: number): number`
  - `getLinearAttenuation(id: MaterialId, energyKeV: number): number` (`cm^-1`)
- Produces in `src/physics/spectrum.ts`:
  - `SpectrumBin = { energyKeV: number; fluence: number }`
  - `GeneratorType = 'high-frequency' | 'single-phase'`
  - `XRaySpectrum = { bins: SpectrumBin[]; unfilteredBins: SpectrumBin[]; bands: SpectrumBin[]; meanEnergyKeV: number; effectiveEnergyKeV: number; maxEnergyKeV: number; totalFluence: number; hvlMmAl: number; kAlphaFluence: number; kBetaFluence: number }`
  - `generateSpectrum(kvp: number, mas: number, addedFilterMm: number, generator?: GeneratorType): XRaySpectrum`
  - `computeHVL(bins: SpectrumBin[]): number` (`mm Al`, numeric bisection)
- Produces in `src/physics/dosimetry.ts`:
  - `computeDoseMetrics(params: MachineParams, spectrum: XRaySpectrum): DoseMetrics` (returns `esdMgy`, `dapUGym2`, `ei`, `eiStatus: 'under' | 'optimal' | 'over'`, `magnification`, `unsharpnessMm`, `effectiveBlurPx`, `ssdCm`, `sodCm`, `fieldWidthCm`, `fieldHeightCm`, `hvlMmAl`, `gridCutoffFactor`, `coneCutRatio`, `isGridCutoff`, `isConeCut`).

- [ ] **Step 1: Write the failing test `tests/physics-core.test.ts`**
  Assert:
  - At `60 keV`, `getLinearAttenuation`: `lead > titanium > aluminum > bone > softTissue > adipose > lung > air`.
  - K-edges: `iodine` jumps sharply between `33.1` and `33.3 keV` (`> 4×`); `barium` jumps between `37.3` and `37.6 keV`; `lead` jumps between `87.8` and `88.2 keV`.
  - `generateSpectrum(60, 10, 1.5)` has `maxEnergyKeV === 60`, `kAlphaFluence === 0`, and zero bins above `60 keV`.
  - `generateSpectrum(100, 10, 1.5)` has `kAlphaFluence > 0` and `kBetaFluence > 0` above tungsten K-edge (`69.5 keV`).
  - Beam hardening: raising `addedFilterMm` from `1.0` to `5.0` at `80 kVp` strictly increases `meanEnergyKeV` and `hvlMmAl`, while strictly reducing `totalFluence`.
  - At `80 kVp` with `1.5 mm` added Al (`3.0 mm Al` total eq.), `hvlMmAl` sits within realistic diagnostic range `2.0 – 4.5 mm Al`.
  - Doubling `mas` doubles `totalFluence`, `esdMgy`, `dapUGym2`, and `ei`.
  - Inverse square law: increasing `sidCm` from `100` to `200` cuts `esdMgy` by ~`4×` (accounting for fixed patient thickness / `SSD`).
  - Halving collimation `W` and `H` drops `dapUGym2` by `4×` while keeping `esdMgy` unchanged.
  - Extreme guard: `sidCm = 70, oidCm = 69` returns finite positive `magnification` and `unsharpnessMm` (never `NaN`/`Infinity`).
  - Grid cutoff: angling `angleMLDeg = 20` with `grid: '12:1'` yields `gridCutoffFactor < 0.7` and `isGridCutoff === true`, whereas `grid: 'off'` keeps `gridCutoffFactor === 1`.
  - Cone-cut: `offsetXCm = 24, angleMLDeg = 22` sets `coneCutRatio > 0.1` and `isConeCut === true`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/physics-core.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `materials.ts`, `spectrum.ts`, and `dosimetry.ts`**
  Embed accurate NIST Standard Reference Database 126 `μ/ρ` tables (`15–150 keV` + explicit K-edge bracket points for I, Ba, Pb). Log-log interpolate safely clamped to `[15, 150]`. Build Kramers spectrum + W target self-absorption + `Kα`/`Kβ` lines + inherent `1.5 mm Al eq.` + added Al filtration + 24-band weighted compression for ray-casting.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/physics-core.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/physics/materials.ts src/physics/spectrum.ts src/physics/dosimetry.ts tests/physics-core.test.ts
  git commit -m "feat: add NIST materials, X-ray spectrum, and dosimetry engine"
  ```

---

### Task 3: Parametric 3D Phantoms, Beer-Lambert Ray-Cast Renderer & WebGL2 Accelerator

**Files:**
- Create: `src/physics/phantoms.ts`
- Create: `src/physics/raycastEngine.ts`
- Create: `src/physics/xrayShader.ts`
- Create: `src/physics/raycastWorker.ts`
- Test: `tests/raycast-engine.test.ts`

**Interfaces:**
- Consumes: `MachineParams`, `ExamId`, `ProjectionId`, `DoseMetrics` from `src/types/lab.ts`; `MaterialId`, `getLinearAttenuation` from `src/physics/materials.ts`; `XRaySpectrum`, `generateSpectrum` from `src/physics/spectrum.ts`; `computeDoseMetrics` from `src/physics/dosimetry.ts`.
- Produces in `src/physics/phantoms.ts`:
  - `PrimitiveShape = 'ellipsoid' | 'box' | 'capsule'`
  - `PhantomPrimitive` (`shape`, `material: MaterialId`, `priority: number`, `center: [number, number, number]`, `halfExtents: [number, number, number]`, `rotationDeg?: [number, number, number]`, `shellThicknessCm?: number`, `tag?: 'implant' | 'apron' | 'lung' | 'bone' | 'airway' | 'soft'`)
  - `PhantomDefinition` (`exam: ExamId`, `referenceThicknessCm: number`, `referenceMas: number`, `referenceKvp: number`, `referenceSidCm: number`, `detectorSizeCm: [number, number]`, `primitives: PhantomPrimitive[]`)
  - `getPhantomPrimitives(exam: ExamId, projection: ProjectionId, implantEnabled: boolean): PhantomDefinition`
  - `getBeamGeometry(params: MachineParams): { focalSpot: Vec3; detectorCenter: Vec3; detectorNormal: Vec3; detectorU: Vec3; detectorV: Vec3; beamDir: Vec3; detectorSizeCm: [number, number]; colHalfW: number; colHalfH: number }`
- Produces in `src/physics/raycastEngine.ts`:
  - `RenderOptions = { resolution: number; seed?: number; useProceduralDetail?: boolean }`
  - `RadiographResult = { width: number; height: number; normalized: Float32Array; rawDose: Float32Array; saturatedMask: Uint8Array; starvedMask: Uint8Array; metrics: DoseMetrics; spectrum: XRaySpectrum; backend: 'webgl2' | 'cpu' }`
  - `traceMaterialLengths(origin: Vec3, dir: Vec3, primitives: PhantomPrimitive[]): Float32Array` (priority-subtracted interval CSG returning exact cm path length per `MaterialId`, zero double-counting)
  - `renderRadiographCPU(params: MachineParams, options?: RenderOptions): RadiographResult`
  - `applyDisplayMapping(rawDose: Float32Array, maskInsideCollimation: Uint8Array, params: MachineParams, metrics: DoseMetrics): { normalized: Float32Array; saturatedMask: Uint8Array; starvedMask: Uint8Array }`
- Produces in `src/physics/xrayShader.ts`:
  - `renderRadiograph(params: MachineParams, options?: RenderOptions): RadiographResult` (uses cached WebGL2 offscreen context with shader acceleration when supported & float readback succeeds, and transparently falls back to `renderRadiographCPU` on any error or unsupported device).

- [ ] **Step 1: Write the failing test `tests/raycast-engine.test.ts`**
  Assert:
  - Priority subtraction: a ray passing through a `bone` sphere (`priority 3`) centered inside a `softTissue` box (`priority 1`) returns `bone` length equal to sphere diameter and `softTissue` length equal to `boxThickness - sphereDiameter` (no double-counting!).
  - All 5 exams (`chest`, `hand`, `knee`, `skull`, `stepWedge`) render finite pixel buffers in `[0, 1]` with meaningful contrast (`max - min > 0.25`) and `backend === 'cpu'`.
  - Step-wedge attenuation monotonicity: comparing thicker Aluminum/Bone/Lead steps yields strictly lower `rawDose` (higher radiographic whiteness).
  - Dual tone mapping: raising `mas` from `1` to `20` on `chest` in `fixed` mode shifts median `normalized` brightness darker significantly (`delta > 0.1`), while in `dr-auto` mode keeps median `normalized` anchored near `0.5 ± 0.08` and measurably reduces pixel noise std-dev.
  - Off-detector / Cone-Cut extreme: `offsetXCm = 25, angleMLDeg = 25, collimationWCm = 10, collimationHCm = 10` succeeds with zero `NaN`/`Infinity` values; unexposed pixels outside lead collimator blades receive zero dose and render bright unexposed radiographic margin (`normalized >= 0.92`, standard inverted film/DR convention where zero-dose lead shielding appears bright white).
  - Grid behavior: enabling `grid: '8:1'` on `chest` at constant `mAs` lowers `rawDose` (Bucky factor) AND raises bone-to-lung contrast ratio (`(I_lung - I_bone) / I_lung`).
  - Blur scale: on `hand` with `oidCm = 25` and `focalSpot = 'large'`, `educational` blur produces lower high-frequency gradient variance than `physical` blur.
  - Projections differ: `chest PA` vs `chest AP` and `knee AP` vs `knee LAT` produce distinct image buffers (`meanAbsDiff > 0.02`).
  - Fallback behavior: in jsdom (no WebGL2), `renderRadiograph` seamlessly falls back to `backend: 'cpu'` without throwing.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/raycast-engine.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `phantoms.ts`, `raycastEngine.ts`, `xrayShader.ts`, and `raycastWorker.ts`**
  Craft recognizable, well-proportioned multi-material 3D phantoms for:
  - `chest`: torso envelope, left/right lungs, heart/mediastinum, trachea/bronchi, thoracic spine + spinous processes, sternum, 10 paired curved ribs, clavicles, diaphragm, optional pacemaker/coin + lead apron hint.
  - `hand`: palm/fingers soft tissue, radius/ulna distal ends, carpals, 5 metacarpals, phalanges with clear joint gaps, optional titanium ring/screw.
  - `knee`: femur shaft + condyles, tibia plateau + fibula head, patella, fat pad, soft tissue, optional titanium plate + screws.
  - `skull`: cranial vault shell (cortical bone), brain soft tissue, frontal/maxillary/sphenoid air sinuses, orbits, mandible, C1–C3 hints.
  - `stepWedge`: 5 rows (`Al`, `Water/Soft Tissue`, `Bone`, `Titanium`, `Lead`) × 5 increasing thickness steps.
  Implement WebGL2 shader fast-path (`xrayShader.ts`) for desktop/mobile GPUs and keep `raycastEngine.ts` + `raycastWorker.ts` as exact reference/fallback.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/raycast-engine.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/physics/phantoms.ts src/physics/raycastEngine.ts src/physics/xrayShader.ts src/physics/raycastWorker.ts tests/raycast-engine.test.ts
  git commit -m "feat: add 3D parametric phantoms and Beer-Lambert raycast engine"
  ```

---

### Task 4: Guided Clinical Scenarios Engine

**Files:**
- Create: `src/physics/scenarios.ts`
- Test: `tests/scenarios.test.ts`

**Interfaces:**
- Consumes: `MachineParams`, `DoseMetrics`, `ScenarioDefinition`, `ScenarioEvaluation` from `src/types/lab.ts`; `generateSpectrum` from `src/physics/spectrum.ts`; `computeDoseMetrics` from `src/physics/dosimetry.ts`.
- Produces:
  - `SCENARIOS: ScenarioDefinition[]` (5 missions: `'chest-pa'`, `'hand-pa'`, `'knee-implant'`, `'grid-scatter'`, `'alara-sharpness'`)
  - `evaluateScenario(scenario: ScenarioDefinition, params: MachineParams, metrics: DoseMetrics): ScenarioEvaluation`

- [ ] **Step 1: Write the failing test `tests/scenarios.test.ts`**
  Assert:
  - `SCENARIOS` has length `5` with unique IDs matching `src/i18n/{ar,en}.ts`.
  - For every scenario, `evaluateScenario(s, s.idealParams, computeMetrics(s.idealParams)).score === 100` and all criteria `passed === true`.
  - For every scenario, `evaluateScenario(s, s.initialParams, computeMetrics(s.initialParams)).score < 70` (each starts with clear mistakes to solve).
  - Turning off the grid in `'grid-scatter'` or opening collimation to `43×43` in `'alara-sharpness'` fails the exact named criterion and includes non-empty `feedbackKey`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/scenarios.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/physics/scenarios.ts`**
  Define all 5 scenarios (`chest-pa`, `hand-pa`, `knee-implant`, `grid-scatter`, `alara-sharpness`) with clinically sound target ranges, initial setups, `idealParams`, and pure rubric checks producing weighted score `0–100`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/scenarios.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/physics/scenarios.ts tests/scenarios.test.ts
  git commit -m "feat: add 5 graded clinical and physics scenarios"
  ```

---

### Task 5: 3D Virtual DR X-Ray Room & Direct Tube Dragging

**Files:**
- Create: `src/scene/textures.ts` (procedural canvas textures: ceramic floor tiles, rail cm ruler, trefoil radiation warning decal, live tube head digital angle/SID display)
- Create: `src/scene/roomScene.ts`
- Create: `src/scene/controls.ts`
- Test: `tests/scene-math.test.ts` (pure coordinate & rail-clamping helpers shared by `roomScene.ts` / `controls.ts`)

**Interfaces:**
- Consumes: `MachineParams`, `CameraPreset`, `DragMode` from `src/types/lab.ts`; `getPhantomPrimitives` from `src/physics/phantoms.ts`.
- Produces in `src/scene/roomScene.ts`:
  - `RoomSceneController` class with:
    - `constructor(container: HTMLElement, callbacks: { onDragTubeParams: (patch: Partial<MachineParams>) => void })`
    - `syncParams(params: MachineParams): void`
    - `setDragMode(mode: DragMode): void`
    - `setCameraPreset(preset: CameraPreset): void`
    - `triggerExposurePulse(): void`
    - `resize(): void`
    - `dispose(): void`
- Produces in `src/scene/controls.ts`:
  - `computeTubeWorldPose(params: MachineParams)` and `projectDragToTubeOffset(...)` pure helpers so both `roomScene.ts` and unit tests share exact crane kinematics!

- [ ] **Step 1: Write the failing test `tests/scene-math.test.ts`**
  Assert:
  - `computeTubeWorldPose` places the focal spot exactly `sidCm / 100` meters away from the active station's detector center along the station normal when offset & angles are `0`.
  - Both `'table'` (horizontal detector, vertical beam down `-Y`) and `'bucky'` (vertical detector, horizontal beam toward wall) maintain right-handed orthogonal axes.
  - `projectDragToTubeOffset` clamps X/Y dragging cleanly inside `[-25, 25]` cm and SID handle inside `[70, 200]` cm.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/scene-math.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/scene/textures.ts`, `src/scene/controls.ts`, and `src/scene/roomScene.ts`**
  Build stylized clinical DR room: warm-neutral tiled floor, matte wall panels, lead door with radiation trefoil sign, lead-glass operator barrier + console desk/monitors, ceiling dual-rail crane + telescoping column + X-ray tube head with live canvas SID/angle badge, rotating dual-blade collimator + illuminated light-field rectangle & laser crosshair projected accurately onto patient/detector, floating radiolucent table with Bucky tray, upright chest Bucky stand, articulated stylized patient mannequin reposing cleanly per `(exam, projection)`, optional translucent internal anatomy ghost overlay derived from `getPhantomPrimitives`, brief amber/cyan exposure beam-cone pulse on `Expose`, and raycasted drag handles active only when `dragMode === 'tube'` (orbit paused during handle drag so mobile touch never fights!). Cap DPR at `2`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/scene-math.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/scene/textures.ts src/scene/controls.ts src/scene/roomScene.ts tests/scene-math.test.ts
  git commit -m "feat: add 3D DR X-ray room scene with direct tube dragging"
  ```

---

### Task 6: Interactive 3D X-Ray Tube Cutaway Scene

**Files:**
- Create: `src/scene/tubeCutawayScene.ts`

**Interfaces:**
- Consumes: `MachineParams`, `TubePartId` from `src/types/lab.ts`.
- Produces in `src/scene/tubeCutawayScene.ts`:
  - `TubeCutawayController` class with:
    - `constructor(container: HTMLElement, callbacks: { onSelectPart: (part: TubePartId) => void })`
    - `syncParams(params: MachineParams): void`
    - `focusPart(part: TubePartId | null): void`
    - `triggerTestFire(): void`
    - `resize(): void`
    - `dispose(): void`

- [ ] **Step 1: Implement `src/scene/tubeCutawayScene.ts`**
  Model cutaway/exploded tube housing with all **10 selectable raycasted parts** (`cathode`, `focusingCup`, `electronBeam`, `anode`, `stator`, `focalTrack`, `envelope`, `housing`, `windowFilter`, `collimator`), glowing rotating tungsten anode disk, animated cathode-to-anode electron stream (speed scales with `kVp`, particle count/opacity scales with `mAs`), line-focus target highlight switching between `0.6 mm` small & `1.2 mm` large spot, adjustable Al filter plate thickness, adjustable collimator blades opening/closing with `collimationWCm`/`HCm`, exiting X-ray cone tinted with anode **heel-effect** gradient strip, smooth camera lerping on part click, and subtle highlight halo.

- [ ] **Step 2: Type-check to confirm zero TypeScript errors**
  Run: `npx tsc --noEmit`
  Expected: Exit code `0`.

- [ ] **Step 3: Commit**
  ```bash
  git add src/scene/tubeCutawayScene.ts
  git commit -m "feat: add interactive 3D X-ray tube cutaway scene"
  ```

---

### Task 7: Responsive Arabic-First UI Components & App Integration

**Files:**
- Create: `src/components/TopBar.tsx`
- Create: `src/components/Viewport.tsx`
- Create: `src/components/ConsolePanel.tsx`
- Create: `src/components/RadiographViewer.tsx`
- Create: `src/components/TubeInspector.tsx`
- Create: `src/components/PhysicsLab.tsx`
- Create: `src/components/ScenariosPanel.tsx`
- Create: `src/components/MobileSheet.tsx`
- Create: `src/components/InfoModal.tsx`
- Create: `src/App.tsx`
- Create: `src/main.tsx`

**Interfaces:**
- Consumes: store (`src/store/useLabStore.ts`), `i18n` (`src/i18n/index.ts`), `renderRadiograph` (`src/physics/xrayShader.ts`), `generateSpectrum` (`src/physics/spectrum.ts`), `computeDoseMetrics` (`src/physics/dosimetry.ts`), `MATERIALS` (`src/physics/materials.ts`), `SCENARIOS`/`evaluateScenario` (`src/physics/scenarios.ts`), `RoomSceneController`, `TubeCutawayController`, `audio.ts`, `registerSW.ts`.

- [ ] **Step 1: Build `TopBar.tsx`, `InfoModal.tsx`, and `Viewport.tsx`**
  Ensure every numeric/unit badge wraps values in `<span dir="ltr" className="tabular-nums">`. Add AR/EN toggle (updates `document.documentElement.dir` and `lang`), Projector Mode toggle (enlarged fonts & high-contrast outlines), Audio toggle (muted default), and Info/Disclaimer modal clearly noting educational dose estimates, NIST DB 126 reference, `×3.5` blur scaling option, and procedural detail layer.

- [ ] **Step 2: Build `ConsolePanel.tsx`, `RadiographViewer.tsx`, and `TubeInspector.tsx`**
  - `ConsolePanel`: Station, Exam, Projection, `kVp`, `mAs`, `SID`, `OID`, Offset X/Y, CC/ML Angle, Collimation W×H, Filter, Grid, Focal Spot + Blur Scale toggle, Display Mode (`Fixed` / `DR Auto`), Implant & Anatomy Ghost toggles, Auto-Center button, and live `ESD / DAP / EI / MF / Ug / HVL` badges.
  - `RadiographViewer`: High-contrast diagnostic canvas with smooth drag preview (`256×256` throttled) & crisp capture (`512×512` on release / Expose), zoom/pan, W/L sliders, invert, clipping warning tint (`saturated`/`starved`), `R/L` + projection lead marker, 4-slot filmstrip + **A/B Side-by-Side Compare** showing `ΔkVp`, `ΔmAs`, `ΔDAP`, `ΔEI`.
  - `TubeInspector`: 10 clickable part chips synced to `tubeCutawayScene`, bilingual explanation card + "Why it matters clinically", `Test Fire` button, visual thermal load bar, and Heel Effect mini-diagram.

- [ ] **Step 3: Build `PhysicsLab.tsx`, `ScenariosPanel.tsx`, `MobileSheet.tsx`, `App.tsx`, and `main.tsx`**
  - `PhysicsLab`: Lightweight crisp SVG charts for Spectrum (unfiltered vs filtered, `Kα`/`Kβ`, `E_avg`, `HVL`), NIST log-scale `μ/ρ` curves (toggleable materials + K-edge labels), Beer-Lambert slab transmission meter, Inverse Square Law visualizer, and one-click **15% Rule** comparator (`+15% kVp, ÷2 mAs`).
  - `ScenariosPanel`: 5 mission cards, prompt, live checklist, Submit/Grade button with score ring & itemized bilingual feedback, and "Apply Ideal Settings" button.
  - `MobileSheet`: Clean swipeable/tabbed bottom sheet (`collapsed` / `half` / `expanded`) for `<1024px` with tabs: `التحكم`, `الصورة`, `التموضع`, `الجرعة` + floating `EXPOSE` button above sheet.
  - `App.tsx`: Desktop `60/40` split (collapsible console drawer) vs Mobile stack; pre-renders one ready **Chest PA** capture on frame 1 so the screen is immediately alive! Registers `sw.js` via `registerServiceWorker()`.

- [ ] **Step 4: Run full unit test suite, type check, and production build**
  Run: `npx vitest run; npx tsc --noEmit; npm run build`
  Expected: All Vitest tests PASS, `tsc` exits `0`, `vite build` produces `dist/` with bundled local Arabic font and zero errors.

- [ ] **Step 5: Commit**
  ```bash
  git add -A
  git commit -m "feat: implement full responsive virtual X-ray room UI and learning modes"
  ```

---

### Task 8: Live Visual Verification, Polish & Deployment Check

- [ ] **Step 1: Inspect live production build (`npx vite preview --port 4173`) in desktop (`1440×900`) and mobile (`390×844`) viewports**
  Using the browser subagent: verify zero console/page errors, zero failed/external network requests, crisp 3D DR room rendering, visible X-ray radiograph matching Chest PA, Tube Cutaway with clickable hotspots, Physics Lab SVG plots, Scenarios grading & ideal-apply, A/B compare, Projector Mode, AR/EN RTL/LTR flip, and zero horizontal overflow on mobile `360–390 px` width.

- [ ] **Step 2: Fix any visual, layout, RTL, shader, or UX defects found in Step 1**
  Re-verify fixes with `npx vitest run`, `npx tsc --noEmit`, `npm run build`, and updated screenshots.

- [ ] **Step 3: Check offline/bundle budget & write concise `README.md`**
  Confirm `dist/` asset sizes (target gzipped `< 2 MB` initial load), verify `base: './'` relative URLs, write bilingual `README.md` with local run, build, GitHub Pages deploy, and classroom Wi-Fi LAN hosting commands, and commit.
  ```bash
  git add -A
  git commit -m "docs: add bilingual README and final polish"
  ```

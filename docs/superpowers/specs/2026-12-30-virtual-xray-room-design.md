# Virtual X-Ray Room (غرفة الأشعة الافتراضية) — Design Document

**Date:** 2026-12-30  
**Status:** Updated after builder review & user decisions (pending final sign-off to begin planning)  
**Target Workspace:** `c:\Users\kalifa\Downloads\xray`  
**Inspiration:** MedVR / medspace.VR virtual radiography rooms + Beer-Lambert GPU X-ray simulation physics from [`emartg/gvirtual-xray`](https://github.com/emartg/gvirtual-xray) (gVirtualXRay 2.1.0).

---

## 1. Intent & Why

Arabic-speaking radiology and radiography equipment students (`طلبة الأشعة والأجهزة`) need a safe, accessible, zero-radiation way to practice operating a digital radiography (DR) X-ray machine—moving and angling the tube, setting collimation and Source-to-Image Distance (`SID`), choosing exposure factors (`kVp`, `mAs`, filtration, grid, focal spot), understanding how the X-ray tube generates radiation internally, and immediately seeing how every decision changes both the resulting radiograph and patient dose.

Commercial VR radiography simulators (MedVR, medspace.VR, Davak Medical VR, Virtual Medical Coaching) are closed/paid and typically target VR headsets or desktop installs. Meanwhile, the linked open-source repository `emartg/gvirtual-xray` is a C++-only core library with no GUI, no Python wrappers, no prebuilt binaries, and no mobile support.

This project delivers a **self-contained, responsive 3D web application** inspired by MedVR that runs straight in the browser on **desktop computers and mobile phones** with Arabic-first RTL UI (plus bilingual radiology terminology and an instant AR/EN toggle) and physically grounded Beer-Lambert X-ray simulation.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **MedVR-style 3D DR X-ray room in the browser:** Ceiling-suspended X-ray tube on rails, rotating collimator with live illuminated light field & crosshair, floating radiolucent examination table with tabletop Bucky, upright chest Bucky stand, lead-glass observation barrier, operator console, and stylized patient mannequin with an optional internal anatomy ghost overlay.
2. **Real-time physically grounded X-ray image synthesis:** Every radiograph is computed dynamically from the actual 3D source-to-detector geometry and material path lengths using a polychromatic Beer-Lambert attenuation model with embedded **NIST Standard Reference Database 126** mass attenuation curves ($\mu/\rho$ for air, lung, adipose/fat, water/soft tissue, cortical bone, aluminum, titanium, lead, iodine, barium).
3. **Desktop AND mobile usability:** Works seamlessly with mouse/keyboard on computers and touch gestures on phones/tablets, plus a high-contrast classroom **Projector Mode** (enlarged labels and readouts for lecturing).
4. **Arabic-first RTL + bilingual terms:** Clear Arabic interface with properly isolated LTR technical units/symbols (`kVp`, `mAs`, `SID`, `OID`, `DAP`, `EI`, `mGy`, `cm`) and an instant AR/EN language switch.
5. **Four cohesive learning modes:**
   - **Virtual X-Ray Room (غرفة الأشعة الافتراضية):** Interactive positioning, technique adjustment, live exposure, radiograph viewer with zoom/pan, Window/Level, invert, anatomical marker toggle, and A/B side-by-side comparison.
   - **X-Ray Tube Cutaway (تشريح أنبوبة الأشعة):** Interactive 3D cutaway/exploded tube housing with clickable labeled parts, animated electron beam & rotating tungsten anode, focal spot line-focus principle, added filtration, and anode heel-effect visualization synced with current `kVp` and `mAs`.
   - **Physics & Exposure Lab (مختبر الفيزياء):** Live charts synced to the controls: polychromatic Bremsstrahlung + tungsten characteristic spectrum (before vs. after filtration, demonstrating beam hardening), material $\mu/\rho$ curves vs. keV, Beer-Lambert transmission meter, inverse square law visualizer (`SID` vs. intensity), and 15% rule (`kVp`/`mAs`) comparator.
   - **Guided Clinical Scenarios (سيناريوهات التدريب):** 5 progressive hands-on exercises with automated rubric scoring and Arabic corrective explanations.
6. **Zero-install static deployment:** Builds to static assets (`dist/`) that run fully offline after first load and can be hosted free (GitHub Pages, Netlify, or local classroom Wi-Fi) with zero backend server.

### Non-Goals (Out of Scope for v1)
- VR headset (`WebXR`) support.
- Backend server, student accounts, logins, cloud database, or instructor LMS grading portal.
- Compiling or linking the native C++ `emartg/gvirtual-xray` binary or `xraylib`.
- Real clinical DICOM patient datasets or diagnostic medical claims (explicitly labeled as an **educational simulation**).
- Additional modalities (CT gantry, MRI, Fluoroscopy, C-Arm, Ultrasound, Mammography) in v1—though scene/physics modules should stay cleanly decoupled so future modalities can be added as new stations.

### Anti-Goals (Failure Conditions)
- A desktop-only CAD layout that overflows, hides critical buttons, or causes slider-vs-orbit touch conflicts on a 360 px mobile viewport.
- Pre-rendered static X-ray images that do not genuinely respond to `kVp`, `mAs`, `SID`, `OID`, tube angle, collimation, filtration, grid, or focal spot.
- Broken RTL/LTR bidi ordering (e.g., flipped minus signs, reversed units like `kVp 80` vs `80 kVp`, scrambled math).
- Multi-megabyte external 3D downloads or runtime CDN dependencies (Google Fonts / external CDNs) that break on weak or offline classroom networks.
- Black-box scoring or image errors without telling the student *why* an exposure is over/under-exposed, foggy, magnified, clipped, or unnecessarily high-dose.

---

## 3. Constraints

- **Development Environment:** Windows, Node.js `v22.23.2`, `npm`, `Git`, `Python 3.14.7`, Radeon RX 570 GPU. No CMake, GCC, or MSVC available or required.
- **Runtime Targets:** Latest Chrome, Edge, Safari (iOS), Firefox. Must use WebGL2 when available with a graceful fallback path (CPU Web Worker / 2D canvas X-ray computation) if WebGL2 floating-point/shader compilation fails on constrained devices.
- **Performance Targets:**
  - 3D room: interactive 60 fps on desktop, ≥30 fps on mid-range mobile GPUs (adaptive pixel ratio capped at `Math.min(devicePixelRatio, 2)` and simplified shadow maps on mobile).
  - X-ray image synthesis: `< 150 ms` desktop / `< 400 ms` mobile for live low-res preview (`256×256` during slider drag); full crisp capture (`512×512`) on slider release or pressing **Expose (`تعريض`)**.
- **Bundle & Offline Constraint:** Bundle fonts locally (e.g., `@fontsource/ibm-plex-sans-arabic` or `@fontsource/cairo`) and keep initial gzipped app payload compact (target `< 2 MB` excluding optional extras; zero external CDN fetches at runtime). Build with relative Vite `base: './'` so `dist/` deploys cleanly on root domains, GitHub Pages subpaths, or plain HTTP local classroom Wi-Fi; include a lightweight Service Worker (PWA precache) that activates only on `https://` or `localhost` and fails silently on plain `http://` LAN hosts.
- **Scientific Transparency:** Separate authoritative **NIST Database 126** attenuation tables from simplified educational formulas (Kramers spectrum approximation, analytical scatter-to-primary ratio, heuristic entrance skin dose / DAP constants). Label dose figures clearly as *educational estimates*.

---

## 4. Approaches Considered

| Approach | Description | Trade-offs | Decision |
|---|---|---|---|
| **1. Pure Client-Side Web 3D (React + TypeScript + Vite + Three.js / WebGL)** | Responsive static web app running Three.js 3D DR room + GPU/Worker polychromatic Beer-Lambert ray-cast X-ray simulator with embedded NIST tables. | Runs on every PC and phone with zero install; works offline; free hosting; MedVR-like 3D interaction. Trade-off: X-ray engine is ported/analytical TypeScript+GLSL rather than linking the literal C++ `gvirtual-xray` binary. | **Selected by user** |
| **2. Hybrid Web UI + Backend Server (`emartg/gvirtual-xray` C++)** | Browser frontend sends parameters to a PC/GPU backend running compiled `emartg/gvirtual-xray` + `xraylib`. | Uses the exact original repo and `xraylib` tables, but requires heavy MinGW-w64 + CMake ≥ 3.26 build, an always-on GPU server, breaks offline mobile usage, and bottlenecks under concurrent classroom load. | Rejected |
| **3. 2D-Only Cross-Section Physics Simulator** | Fast 2D diagram showing tube, beam cone, phantom slice, console, and resulting image/charts. | Lightest and fastest to build, ideal for pure radiation physics, but lacks the immersive MedVR-style 3D room, tube positioning, angulation, and equipment familiarity the instructor wants. | Rejected |

---

## 5. System Architecture & Module Design

### 5.1 Tech Stack *(builder calls)*
- **Framework & Build:** Vite + React 18/19 + TypeScript (strict mode).
- **3D Rendering:** Three.js (`three` + `@types/three`) managed via clean scene controller classes inside `src/scene/` (imperative lifecycle for predictable disposal, resize, adaptive DPR, and zero React re-render overhead during 60 fps orbiting).
- **State Management:** Zustand store (`src/store/useLabStore.ts`) holding all machine parameters, station selection, phantom choice, active mode, language (`ar` | `en`), projector mode, captured radiographs (up to 4 slots with A/B compare), scenario progress, and UI drawer state.
- **Styling & I18n:** Tailwind CSS using RTL-safe logical properties (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`), local Arabic font package (`@fontsource/ibm-plex-sans-arabic`), typed dictionary `src/i18n/{ar,en}.ts` covering every label, tooltip, error, and scenario rubric.
- **Charts (Physics Lab):** Lightweight SVG components (no heavy charting library needed) reacting directly to `src/physics/`.
- **Testing:** Vitest for pure TypeScript physics/dosimetry/scenario unit tests; automated browser verification (Playwright or visual inspection across desktop `1440×900` and mobile `390×844` viewports).

### 5.2 Directory Layout
```text
src/
  physics/
    materials.ts       # NIST DB 126 μ/ρ tables (15–150 keV) + log-log interpolation
    spectrum.ts        # Kramers Bremsstrahlung + W Kα/Kβ lines + Al filtration + beam hardening
    phantoms.ts        # Parametric 3D multi-material CSG definitions (5 exam phantoms)
    raycastEngine.ts   # Divergent-ray Beer-Lambert renderer (Worker/CPU fallback + reference impl)
    xrayShader.ts      # WebGL2 offscreen fragment shader matching raycastEngine.ts
    dosimetry.ts       # ESD (mGy), DAP (µGy·m²), EI, magnification MF, unsharpness Ug, heel effect
    scenarios.ts       # 5 clinical/physics exercises + pure grading rubric functions
  scene/
    roomScene.ts       # 3D DR room, crane rails, tube head, collimator light-field, table, Bucky, patient
    tubeCutawayScene.ts# 3D exploded/cutaway X-ray tube with animated electrons & rotating anode
    controls.ts        # Orbit + constrained tube drag gizmo + touch-friendly interaction guards
  store/
    useLabStore.ts     # Single source of truth for machine state, captures, mode, language, scenarios
  i18n/
    ar.ts              # Arabic UI + bilingual medical terms
    en.ts              # English UI
  components/
    Viewport.tsx       # Hosts active Three.js scene + floating quick actions / mobile Expose button
    ConsolePanel.tsx   # Machine controls (kVp, mAs, SID, OID, angle, collimation, filter, grid, focal spot)
    RadiographViewer.tsx # Zoom/pan, Window/Level, invert, saturation overlay, markers, A/B compare
    PhysicsLab.tsx     # Interactive spectrum, attenuation, Beer-Lambert, inverse-square, 15% rule views
    TubeInspector.tsx  # Component info card synced with clickable 3D tube cutaway hotspots
    ScenariosPanel.tsx # Case list, objective checklist, submit/grade button, feedback breakdown
    TopBar.tsx         # Mode tabs, AR/EN toggle, Projector Mode, Info/Disclaimer modal
    MobileSheet.tsx    # Responsive swipeable/tabbed bottom sheet for viewports < 1024 px
  App.tsx
  main.tsx
```

---

## 6. Physics & Radiograph Engine Specification

### 6.1 Materials (`materials.ts`)
Embed NIST Standard Reference Database 126 mass attenuation coefficients $\mu/\rho$ ($\text{cm}^2/\text{g}$) and nominal mass densities $\rho$ ($\text{g/cm}^3$) at standard photon energies `[15, 20, 30, 40, 50, 60, 80, 100, 120, 150]` keV (plus explicit K-edge bracket points for Iodine `33.1/33.2 keV`, Barium `37.4/37.5 keV`, Tungsten `69.5/69.6 keV`, Lead `88.0/88.1 keV`). Compute linear attenuation $\mu(E) = (\mu/\rho)(E) \cdot \rho$ using log-log interpolation between tabulated energy nodes:
- Air (`ρ = 0.001205`)
- Lung tissue, inflated (`ρ = 0.26`)
- Adipose / fat (`ρ = 0.95`)
- Water / soft tissue (`ρ = 1.04`)
- Cortical bone (`ρ = 1.92`)
- Aluminum `Al` (`ρ = 2.70`) — added filtration & step-wedge
- Titanium `Ti` (`ρ = 4.50`) — orthopedic implant demonstration
- Iodine contrast `I` (diluted solution optional / step-wedge)
- Barium `Ba` (optional step-wedge sample)
- Lead `Pb` (`ρ = 11.35`) — shielding / collimator blades / gonadal apron demonstration

### 6.2 X-Ray Tube Spectrum (`spectrum.ts`)
Generate photon fluence spectrum $S(E)$ in 1 keV bins up to `E_max = kVp`:
- Continuous Bremsstrahlung via Kramers' law: $S_{\text{cont}}(E) \propto Z \cdot \left(\frac{E_{\max} - E}{E}\right)$ (for $E \le E_{\max}$, weighted by self-filtration inside the tungsten target so very low-energy photons fall off realistically).
- Characteristic tungsten peaks added when `kVp > 69.5`: $K_\alpha \approx 59.3\text{ keV}$ and $K_\beta \approx 67.2\text{ keV}$, scaled proportionally to $(kVp - 69.5)^{1.65}$.
- Apply inherent filtration (fixed `1.5 mm Al eq.`) + adjustable added filtration (`1.0 – 6.0 mm Al`, default `1.5 mm` extra → total `3.0 mm Al eq.`).
- Scale total fluence linearly by `mAs` and by generator factor (High-Frequency default `1.0`; optional Single-Phase ripple `0.65` in Physics Lab for comparison).
- Compress bins into `24` (or `32`) energy-weighted bands for fast GPU/Worker image synthesis while preserving K-edge and beam-hardening behavior. Keep the full 1 keV spectrum for Physics Lab plotting.

### 6.3 Divergent-Ray Geometry & Parametric 3D Phantoms (`phantoms.ts`)
Every pixel `(u, v)` on the flat-panel detector traces an actual 3D ray from the **focal spot** $\mathbf{S}$ to pixel position $\mathbf{P}(u, v)$ on the detector plane (respecting tube X/Y offset, craniocaudal/mediolateral **angulation**, `SID`, `OID`/table offset, and detector physical size).

Each phantom is built from **pure analytic 3D multi-material primitives** (axis-aligned & rotated ellipsoids, boxes, capped cylinders/capsules, hollow shells/tubes with priority layering so higher-priority internal structures displace surrounding soft tissue rather than double-counting!):
1. **Chest (`الصدر — Chest PA / AP`)** *(Upright Bucky or Table)*: Thoracic soft-tissue envelope, right/left inflated lung volumes, mediastinum & cardiac silhouette, trachea/main bronchi air columns, thoracic spine vertebrae + spinous processes, sternum, curved paired ribs (posterior + anterior arcs), clavicles, scapulae hints, subtle diaphragm dome, plus optional **lead apron / pacemaker / metal coin** toggle so students see high-Z attenuation!
2. **Hand / Wrist (`اليد والرسغ — Hand PA`)** *(Tabletop)*: Soft-tissue palm/fingers silhouette, radius & ulna distal shafts, simplified carpal cluster, 5 metacarpals, proximal/middle/distal phalanges with clear joint spaces, optional titanium screw/ring artifact toggle!
3. **Knee (`الركبة — Knee AP / Lateral`)** *(Table or rotated)*: Distal femur condyles, proximal tibia plateau & fibula head, patella, soft tissue/fat pad, optional orthopedic titanium plate + screws toggle.
4. **Skull (`الجمجمة — Skull AP / Lateral`)** *(Upright Bucky or Table)*: Outer cranial vault shell (`cortical bone` thickness!), inner brain soft-tissue mass, frontal/maxillary/sphenoid air sinuses, orbits, nasal septum, mandible + cervical C1–C3 hints.
5. **Physics Calibration Step-Wedge (`مصفوفة المعايرة الفيزيائية`)** *(Table)*: 5 stepped thickness blocks each of Aluminum, Water/Soft Tissue, Cortical Bone, Titanium, and Lead — ideal for teaching Beer-Lambert attenuation, beam hardening, contrast vs. `kVp`, and K-edge / shielding!

*Priority subtraction rule:* Each ray collects exact entry/exit intervals `[t_in, t_out]` for overlapping primitives sorted by layer priority (e.g., Implant > Bone > Airway/Lung > Soft Tissue > Ambient Air), ensuring zero double-counting of attenuation paths—matching `gVirtualXray`'s exact physical intent without requiring mesh files.

*Supported projections & patient poses (v1, approved by user):*
- `Chest`: **PA** and **AP** (Upright Bucky or Table; standing vs. supine pose).
- `Hand / Wrist`: **PA** (Tabletop; seated forearm/hand resting on cassette).
- `Knee`: **AP** and **Lateral** (Table; supine vs. side-lying/rotated leg pose).
- `Skull`: **AP** and **Lateral** (Upright Bucky or Table; facing or turned head pose).
- `Physics Calibration Step-Wedge`: **Top-down AP** (Table).

Each exam updates both the 3D stylized mannequin pose/orientation (plus optional bone/organ ghost overlay) and the corresponding ray-cast phantom transform & `R/L`/`PA`/`AP`/`LAT` lead marker.

*Subtle procedural anatomical realism (builder call, disclosed in UI):* Layered softly inside the `lung` (delicate branching vascular/bronchial modulation) and `bone` (fine trabecular texture) masks on top of exact NIST Beer-Lambert path-length attenuation so radiographs resemble clinical DR images rather than flat geometric silhouettes while preserving physically correct energy/contrast response. The Info/Disclaimer panel discloses this procedural texture layer.

### 6.4 Image Formation, Artifacts & Detector Model
For each pixel:
1. **Collimation Clipping:** Project ray through the collimator blade aperture (rectangular field width × height in `cm` projected at detector plane). Rays outside the blade opening are blocked (only tiny leakage/penumbra edge) so students immediately see white/unexposed collimation borders!
2. **Anode Heel Effect:** Apply realistic linear/smooth intensity gradient along the anode-cathode tube axis (~±12–18% across large fields at short `SID`, weaker at longer `SID`).
3. **Beer-Lambert Primary Transmission:** For each energy band $k$, compute detector absorbed energy $I_p = \sum_k S_k \cdot \frac{\text{SID}_{\text{ref}}^2}{r^2} \cdot \exp\!\left(-\sum_m \mu_m(E_k)\, L_m\right) \cdot \eta_{\text{det}}(E_k)$.
4. **Scatter & Grid:** Estimate smooth low-frequency scatter fluence $I_s$ proportional to soft-tissue path thickness, collimated field area ($W \times H$), and `kVp` factor. When **Grid** is enabled (e.g., `8:1` or `12:1`), attenuate scatter sharply (e.g., ×0.22 / ×0.14) while applying realistic **Bucky Factor** primary loss (~×0.65 / ×0.55) so students learn *why* grids improve contrast **at the cost of higher required `mAs`/dose**!
5. **Focal Spot Geometric Unsharpness:** Convolve/blur with separable Gaussian matching $U_g = f \cdot \frac{\text{OID}}{\text{SOD}}$ (Small focal spot `0.6 mm` vs. Large `1.2 mm`). Because physical `Ug / pixelSize` on a full `43×43 cm` (`512×512 px`, `~0.84 mm/px`) panel is often sub-pixel, include a **Blur Scale toggle** defaulting to **Educational Visual Scale (`×3.5`, clearly badged in UI)** so Small vs. Large focal spot and `OID` changes read clearly on projectors and phones, with a **1:1 Physical Scale** option (`×1.0`) for quantitative realism.
6. **Quantum Mottle (Noise):** Add deterministic-seed Poisson-like photon noise scaled by $1 / \sqrt{N_{\text{photons}}}$ so low `mAs` looks genuinely grainy/noisy and high `mAs` looks crisp!
7. **Display Mapping (Dual Tone-Mapping Mode, approved by user):**
   - **Fixed Educational Window (default for beginners):** Log-compresses detector intensity relative to the active exam's reference exposure so lowering/raising `mAs` or changing `SID` visibly **lightens/washes out or darkens** the radiograph immediately (classic exposure intuition), while keeping manual `W/L` adjustments locked during A/B comparisons.
   - **Real DR Auto-Window Mode (toggleable):** Normalizes median anatomy brightness automatically like modern flat-panel DR detectors, so under-/over-exposure manifests primarily as **quantum mottle noise, saturation clipping tint, and Exposure Index (`EI`)**.
   - Both modes support manual **Window Width / Window Level (`W/L`)**, optional invert, and a **Clipping Warning** overlay distinguishing physical detector saturation from display clamping.

### 6.5 Dosimetry & Geometry Metrics (`dosimetry.ts`)
Display live educational readouts (explicitly tagged as simulated educational estimates):
- **Entrance Skin Dose (`ESD`, `mGy`)**: proportional to `mAs`, `(kVp / 80)^2.2`, filtration reduction factor, and `(100 / SSD)^2`.
- **Dose Area Product (`DAP`, `µGy·m²`)**: `ESD` (in air-kerma equivalent) × collimated field area ($W_{\text{skin}} \times H_{\text{skin}}$) — visually drops immediately when students tighten collimation!
- **Exposure Index (`EI`)**: normalized target indicator (e.g., Green `200–400` Optimal, Amber/Red Under-exposed `<150` or Over-exposed `>600`).
- **Magnification Factor (`MF`)**: `SID / SOD`.
- **Geometric Unsharpness (`Ug`, `mm`)**: `f × OID / SOD`.
- **Half-Value Layer (`HVL`, `mm Al`)**: computed numerically from the *actual* current spectrum `spectrum.ts`!

---

## 7. Learning Modes & Controls

### 7.1 Mode 1: Virtual X-Ray Room (`غرفة الأشعة`)
- **Camera & Direct 3D Tube Manipulation (approved by user):**
  - Mode toggle pill floating in the 3D viewport: **`تحريك الكاميرا` (Orbit)** vs. **`تحريك الأنبوبة` (Drag Tube)** so touch gestures on phones never conflict between camera orbiting and dragging the tube!
  - In *Drag Tube* mode, dragging directly translates the ceiling-mounted tube head in the station's primary X/Y plane (plus a height/SID handle), updates the telescoping crane rails and collimator light field live, and shows floating distance/offset readouts.
  - Preset camera buttons (`منظر الغرفة` / `من زاوية الشعاع — Beam-Eye View` / `لوحة التحكم` / `جانب الطاولة`).
- **Stations & Free Tube Aiming:** Toggle between **Table (`الطاولة`)** (horizontal detector, `SID` default `100 cm`) and **Upright Chest Bucky (`حامل الصدر`)** (vertical detector, `SID` default `180 cm`). Tube aiming is **uncoupled** (students may aim off-center or tilt off the detector to practice avoiding **Cone-Cut** and grid cutoff!), with a quick **`محاذاة تلقائية للمركز` (Auto-Center)** button.
- **Interactive Machine Controls:**
  - Exam Phantom (`Chest`, `Hand/Wrist`, `Knee`, `Skull`, `Step-Wedge`) & **Projection switcher** (`Chest PA/AP`, `Hand PA`, `Knee AP/Lateral`, `Skull AP/Lateral`)
  - `kVp` (`40 – 150`, step `1`)
  - `mAs` (`0.5 – 400`, logarithmic/stepped selector)
  - `SID` (`70 – 200 cm`)
  - `OID` / Table offset (`0 – 40 cm`)
  - Tube Center Offset `X / Y` (`-25 to +25 cm`)
  - **Dual-Axis Tube Angle:** Craniocaudal tilt (`-45° to +45°`) **and** Mediolateral tilt (`-25° to +25°`)
  - Collimation Width `W` & Height `H` (`5 – 43 cm`, synced to real light-field rectangle + crosshair on patient/detector!)
  - Added Filtration (`1.0 – 6.0 mm Al`)
  - Anti-Scatter Grid (`Off` / `8:1` / `12:1`) — includes realistic **grid cutoff** darkening when angled off-axis across the grid lines!
  - Focal Spot (`Small 0.6 mm` / `Large 1.2 mm`) + Blur Scale toggle (`Educational ×3.5` / `Physical 1:1`)
  - Exposure Display Mode toggle (`تعليمي ثابت — Fixed` / `تلقائي — DR Auto`)
  - Patient Mannequin Anatomy Ghost Overlay (`On/Off`) & Optional Foreign Object/Implant toggle (`On/Off`).
- **Exposure Action:** Tactile **Expose (`تعريض`)** button (triggers optional rotor spin-up + exposure flash/sound if audio toggle enabled, animates beam cone pulse briefly, updates crisp `512×512` radiograph, saves to a 4-shot film strip for **A/B Compare**).

### 7.2 Mode 2: X-Ray Tube Cutaway (`تشريح الأنبوبة`)
Interactive 3D cutaway of the tube housing synced to current `kVp`, `mAs`, and Focal Spot:
- **Clickable labeled parts (10):** Cathode Filament (`فتيلة الكاثود`), Focusing Cup (`كوب التجميع`), Electron Beam (`حزمة الإلكترونات`), Rotating Tungsten Anode (`الأنود الدوّار من التنجستن`), Anode Stator & Bearings (`المحرك والمحامل`), Focal Track / Line-Focus Target (`البؤرة البؤرية`), Vacuum Envelope (`الغلاف المفرّغ`), Cooling Oil & Lead Housing (`الزيت المبرد والدرع الرصاصي`), Beam Window & Added Al Filter (`النافذة ومرشح الألمنيوم`), Collimator Blades & Mirror (`شفرات المحدد والمرآة`).
- Clicking any part highlights it smoothly, moves camera close, and displays a concise bilingual Arabic/English explanation card + "Why it matters clinically" note.
- **Test Fire (`نبضة أشعة`)** animates electrons accelerating faster at higher `kVp`, more dense electron flow at higher `mAs`, spinning anode glow, and Bremsstrahlung cone passing through the Al filter and collimator blades.
- Visual **Heel Effect** indicator bar across the exiting beam showing slightly higher intensity on the cathode side vs. anode side.

### 7.3 Mode 3: Physics & Exposure Lab (`مختبر الفيزياء`)
Clean interactive SVG charts synced live with the machine parameters:
1. **X-Ray Spectrum Plot:** Unfiltered vs. filtered spectrum (`keV` vs. intensity), vertical markers for `E_avg`, `E_max = kVp`, and Tungsten `Kα/Kβ` lines, plus computed **HVL (mm Al)** readout.
2. **Mass Attenuation Curves ($\mu/\rho$ vs. keV):** Toggle materials (Air, Lung, Soft Tissue, Bone, Al, Ti, I, Ba, Pb) on a log-scale plot, highlighting photoelectric dominance vs. Compton scatter region and K-edges.
3. **Inverse Square Law Visualizer:** Compare intensity at current `SID` vs. reference `100 cm` with formula $I_2 = I_1 (d_1/d_2)^2$.
4. **15% Rule Helper (`قاعدة 15%`):** One-click comparison showing how raising `kVp` by +15% and halving `mAs` preserves exposure while reducing dose and changing contrast!

### 7.4 Mode 4: Guided Clinical Scenarios (`سيناريوهات التدريب`)
5 built-in interactive missions (each stores target tolerances, clinical prompt in Arabic/English, patient note, automated rubric checks on submit, score out of 100, and itemized feedback explaining *every* missed criterion + button to auto-apply ideal settings for comparison):
1. **Chest PA (`أشعة صدر PA`)**: Upright Bucky, `SID` ~180 cm (`170–190`), high `kVp` (`105–125`), low `mAs` (`1.5–8`), Grid `On`, proper collimation to thoracic cage, centered on mid-thorax, no clipping/excess dose.
2. **Hand PA (`أشعة يد PA`)**: Table, `SID` ~100 cm (`90–110`), low `kVp` (`48–60`), Grid `Off`, Small focal spot (`0.6 mm`), tight collimation around hand/wrist, minimal `OID`.
3. **Knee AP with Implant (`ركبة AP مع تثبيت معدني`)**: Table, `SID` ~100 cm, moderate `kVp` (`65–80`) to visualize both bone and titanium plate, Grid `Off` or `8:1`, centered on joint space.
4. **Grid & Scatter Control (`التحكم بالتشتت والشبكة`)**: Thick-region scenario (`Skull` or `Chest` with Grid turned off initially) — student diagnoses scatter fog, enables Grid, and compensates `mAs` to restore proper `EI` without massive over-exposure.
5. **ALARA & Sharpness (`تقليل الجرعة وحدة الصورة`)**: Starts intentionally bad (high `OID`, wide open `43×43 cm` collimator, Large focal spot, excessive `mAs`). Student tightens collimation, lowers `OID`, selects Small spot, and adjusts `kVp`/`mAs` to achieve optimal `EI` with lowest `DAP` and sharp `Ug`!

---

## 8. UI / UX Layout (Desktop & Mobile)

- **Visual Theme:** Clean dark clinical radiology aesthetic (`#0b1120` slate canvas behind radiograph viewer for proper diagnostic contrast; soft studio hospital lighting inside the 3D room so equipment silhouettes read clearly on classroom projectors too!). High-contrast cyan (`#22d3ee`) active controls and amber/rose/emerald exposure/dose badges.
- **Desktop (`≥ 1024 px`):**
  - Top bar: App title (`غرفة الأشعة الافتراضية`), 4 Mode Tabs, `AR/EN`, `Projector Mode`, `Audio` toggle, `About / Educational Notice`.
  - Main split: Left/Start `60%` 3D Viewport (or Physics Lab) | Right/End `40%` Docked Panel switching cleanly between Radiograph Viewer + compact Technique Console (collapsible to full-screen 3D!).
- **Mobile (`< 1024 px`):**
  - Compact top bar (scroll-safe mode pills + settings menu icon).
  - Upper viewport (`~55–60% vh`) for unobstructed 3D touch orbit/pinch-zoom, floating prominent **Expose (`تعريض`)** button + Beam-Eye View quick chip.
  - Lower swipeable/tabbed **Bottom Sheet** (`collapsed` / `half` / `expanded`) with tabs: `التحكم` (Controls) · `الصورة` (Radiograph) · `التموضع` (Positioning) · `الجرعة` (Dose/Metrics).
- **First-load Experience:** Loads directly into the 3D DR room pre-configured for **Chest PA** with one ready captured sample radiograph already displayed so the screen feels alive on frame 1—no blank screen, no mandatory tutorial wall. Includes a dismissible 1-line educational disclaimer badge.

---

## 9. Decisions & What Is Left to the Builder

### Settled Calls Made During Design & Review
- **Dual brightness display mode (`Fixed Educational` default / `DR Auto-Window` toggle):** approved by user.
- **Full projections (`PA`/`AP`, `Lateral`), dual-axis tube angulation, uncoupled aiming (Cone-Cut + grid cutoff), and per-exam mannequin pose:** approved by user.
- **Direct 3D tube dragging with explicit `Orbit / Drag Tube` toggle + sliders:** approved by user.
- **Focal-spot blur visual scale (`Educational ×3.5` disclosed badge default + `1:1 Physical` toggle):** design call accepted by user.
- **Subtle procedural lung vascular & bone trabecular texture layered over NIST Beer-Lambert path lengths (disclosed in Info panel):** design call accepted by user.
- **Static offline build with `base: './'`, zero external CDNs, and HTTPS/`localhost`-only Service Worker PWA precache:** design call accepted by user.

### Remaining Details Left to the Builder
1. Exact React version (`18` vs `19`), Tailwind version (`3` vs `4`), and minor utility packages (e.g., `lucide-react` for icons).
2. Exact procedural geometry dimensions, textures (subtle procedural canvas floor tiles, ruler markings on rails, radiation trefoil SVG decal), and lighting setup in `roomScene.ts` and `tubeCutawayScene.ts`.
3. Exact coordinates/radii of each primitive in the 5 parametric phantoms (tuned visually so Chest, Hand, Knee, Skull, and Step-Wedge produce immediately recognizable, pedagogically clear radiographs).
4. Choosing whether WebGL2 offscreen shader runs `raycastEngine` as primary with Web Worker CPU fallback, or runs an optimized WebGL2 shader compiled lazily with transparent fallback detection.
5. Subtle Web Audio API synthesized exposure sounds (rotor hum + shutter beep, muted by default).
6. Concrete mobile bottom-sheet implementation (CSS transitions + pointer drag or lightweight sheet hook) without heavy dependencies.
7. Exact file decomposition and Vitest / Playwright verification scripts.

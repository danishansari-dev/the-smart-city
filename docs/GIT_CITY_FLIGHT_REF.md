# Git City Flight Mechanics Reference (`docs/GIT_CITY_FLIGHT_REF.md`)

> **Local Reference Repository:** `E:\git-city` (`srizzon/git-city`, **AGPL-3.0**) — *study behavior & UX only! Never copy AGPL source code, assets, or audio into MIT-licensed `The Smart City`.*

## Verified Control Mapping & Feel (Studied from `E:\git-city\src\components\CityCanvas.tsx`)

| Action | Shortcut / Input | Clean-Room Behavior in `The Smart City` |
|---|---|---|
| **Climb / Pitch Up** | `W` or `ArrowUp` (also `E` / `PageUp`) | `altInput = +1` (smooth eased `climbRate`, nose pitches up to `+0.70 rad`) |
| **Dive / Pitch Down** | `S` or `ArrowDown` (also `PageDown`) | `altInput = -1` (smooth eased `climbRate`, nose pitches down to `-0.70 rad`) |
| **Turn Left** | `A` or `ArrowLeft` | Smooth eased `yawRate` (`TURN_RATE ≈ 1.8–2.0 rad/s`), banks wings left (`±0.55 rad`) |
| **Turn Right** | `D` or `ArrowRight` | Smooth eased `yawRate`, banks wings right |
| **Cruise Throttle** | **Scroll Wheel** | Persistent base speed from `0` (hover below `4 m/s`) up to `58 m/s`; defaults to `28 m/s` on entering Plane Mode |
| **Boost** | Hold `Shift` | `1.85×` current cruise throttle while held, eases back on release; FOV kick (`62° → 74°`) + subtle speed shake |
| **Brake** | Hold `Alt` or `Q` | `0.3×` current cruise throttle while held (`e.preventDefault()` on `AltLeft`/`AltRight` so Windows doesn't focus browser menu) |
| **Walk / Plane Toggle** | `P` | Seamlessly swaps between ground Walk Mode and Mini-Jet Plane Mode |

## Physics & Camera Rules
- **Climb scaling:** `climbTarget = altInput * CLIMB_RATE * max(0.6, sqrt(actualSpeed / DEFAULT_SPEED))`, eased in/out so hovering planes still climb cleanly while fast jets swoop smoothly.
- **Rotation order:** `'YXZ'` Euler (`pitch, yaw, bank`) so banking + climbing never skews axes.
- **Zero-overshoot chase camera:** Fixed camera arm behind the plane (`camDist * (1 + 0.12 * speedK)`), smoothing **only** `camYaw` (shortest-arc `atan2`) and `camY` height lag — never world position — so fast speed never makes the camera lag behind or overshoot turns.

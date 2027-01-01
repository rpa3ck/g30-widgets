# G30 widgets

A full-screen 3D app and two Home-screen widgets for iDrive 7 (MGU), installed with [MGU Store](https://github.com/robertnisipeanu/mgu-store).

| App | Shows |
|---|---|
| **My G30** | Full screen: the car in 3D with its doors, windows, lights, charge, gear, tyres, road and town |
| **Car Status** | A picture of the car with its open doors, indicators and high beams |
| **Smart Glance** | Plug-in hybrids: electric power and regen, oil temperature while warming up, total range |

They only listen to what the car broadcasts. They send no diagnostic requests and change nothing in the car.
**Untested on a car so far.** Unofficial, not affiliated with BMW. Use at your own risk, and not while driving.

## Install

In MGU Store: **Sources > Add source**, type this repository's `owner/name`, choose **Branch > main**. Then install the
apps from the Store page and add them in the BMW Home widget picker. The head unit builds them itself, with the BMW SDK
already on it; no BMW code is in this repository.

## Not known yet

Bonnet, boot and windows (Car Status) and battery charge (Smart Glance) show as `--` until their signals are known. Each
app's **Debug** page shows the raw signals. Found fields go into `config` in the app's `app.json`.

My G30 shows the road and town from the car's navigation, on its own screen only: never saved, logged, sent anywhere or
shown on its Debug page. Its speed on a head unit is not known yet; the Debug page shows drawing times and processor use.

## Credits

- `kit/` is from [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT, `kit/LICENSE`).
- The car pictures are rendered from a model by Mona x Supercars, CC BY 4.0: see `apps/g30_car_status/NOTICE`.
- The 3D car in My G30 is made from the same model, CC BY 4.0: see `apps/g30_car_3d/NOTICE`.

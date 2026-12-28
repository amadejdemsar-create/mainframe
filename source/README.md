# Build it yourself

`window.patch` holds every change to T3 Code 0.1.18.

```sh
git clone --depth 1 --branch v0.1.18 https://github.com/pingdotgg/t3code.git
cd t3code
git apply ../window.patch
vp i
cd apps/web
APP_VERSION=0.1.18 VITE_WINDOW_NAME=Mainframe VITE_WINDOW_BUILD=own vp build
```

`vp` is Vite+, see T3 Code's `docs/operations/00_development.md`. In T3 Code choose the folder `apps/web/dist` under View, Use Custom Frontend. T3 Code's own icons are then still in it; the builds under Releases carry others.

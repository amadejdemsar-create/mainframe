# The source

Mainframe is the web client of T3 Code 0.1.18 with changes. This folder holds all of them:

- [`new/`](new/apps/web/src/components/projectView): the files T3 Code does not have, each at the place it takes there.
- [`t3code.patch`](t3code.patch): the changes in T3 Code's own files.

## Build the window yourself

You need git, about 8 GB of free disk and [Vite+](https://viteplus.dev/guide/), the tool T3 Code itself is built with. It brings the right Node and pnpm along. On Windows use Git Bash.

```sh
git clone https://github.com/amadejdemsar-create/mainframe.git
git clone --depth 1 --branch v0.1.18 https://github.com/pingdotgg/t3code.git
cd t3code
cp -R ../mainframe/source/new/. .
git apply ../mainframe/source/t3code.patch
vp i
cd apps/web
T3CODE_WEB_SOURCEMAP=0 APP_VERSION=0.1.18 VITE_WINDOW_NAME=Mainframe VITE_WINDOW_BUILD=own vp build
```

The window is then in `t3code/apps/web/dist` (160 MB). In T3 Code open View, Use Custom Frontend, and choose that folder.

T3 Code's own icons are still in it. They are not part of its licence, so put others in their place before you pass a build on, as the ones under Releases do.

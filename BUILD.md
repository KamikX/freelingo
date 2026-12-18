# Build

Build production images (frontend, backend)

```sh
docker buildx bake -f bake.hcl
# Architecture amd64 
FREELINGO_BUILD_PLATFORM=linux/amd64 docker buildx bake -f bake.hcl
```
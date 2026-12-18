variable "FREELINGO_BUILD_PLATFORM" {
  default = "linux/arm64"
}

variable "NEXT_PUBLIC_API_URL" {
  default = "http://localhost:8001"
}

group "default" {
  targets = ["backend", "frontend"]
}

target "_local" {
  platforms = [FREELINGO_BUILD_PLATFORM]
  output    = ["type=docker"]
}

target "backend" {
  inherits   = ["_local"]
  context    = "./backend"
  dockerfile = "Dockerfile"
  tags       = ["freelingo-backend:local"]
}

target "frontend" {
  inherits   = ["_local"]
  context    = "."
  dockerfile = "frontend/Dockerfile"
  tags       = ["freelingo-frontend:local"]
  args = {
    NEXT_PUBLIC_API_URL = NEXT_PUBLIC_API_URL
  }
}

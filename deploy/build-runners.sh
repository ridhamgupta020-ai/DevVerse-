#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

build_runner() {
  local image_name="$1"
  local tag="$2"
  local directory="$3"
  echo "Building devverse/${image_name}:${tag}"
  docker build --pull -t "devverse/${image_name}:${tag}" "${ROOT_DIR}/server/runners/${directory}"
}

build_runner python 3.13 python
build_runner node 22 node
build_runner java 21 java
build_runner c 14 c
build_runner cpp 14 cpp
build_runner go 1.23 go
build_runner rust 1.83 rust
build_runner php 8.4 php
build_runner ruby 3.4 ruby
build_runner bash 5.2 bash

echo "All DevVerse runner images are built."

#!/bin/sh
set -eu
cd "$(dirname "$0")"
inc=${NODE_INCLUDE:-$(node -p "require('path').resolve(require('path').dirname(process.execPath),'../include/node')")}
clang++ -std=c++20 -O3 -ffp-contract=off -Wall -Wextra -Werror -fvisibility=hidden -DNAPI_VERSION=9 -I"$inc" -bundle -undefined dynamic_lookup -o engine.next.node engine.cpp
mv engine.next.node engine.node

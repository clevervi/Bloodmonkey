# -*- coding: utf-8 -*-
import io
p = "core.blood"
t = io.open(p, encoding="utf-8").read()
assert 'pub const CORE_VERSION: str = "3.3.0"' in t
t = t.replace('pub const CORE_VERSION: str = "3.3.0"', 'pub const CORE_VERSION: str = "3.4.0"', 1)
io.open(p, "w", encoding="utf-8", newline="\n").write(t)
print("3.4.0")

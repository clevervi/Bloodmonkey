# -*- coding: utf-8 -*-
import io
p = "help.blood"
t = io.open(p, encoding="utf-8").read()
i = t.index('test "keymap_json y search_url_text"')
head = t[:i]
test = t[i:]
test = test.replace('\\u00ed', '\u00ed').replace('\\u00f1', '\u00f1').replace('\\u00e1', '\u00e1')
t = head + test
io.open(p, "w", encoding="utf-8", newline="\n").write(t)
print("ok", "\\u00" in test)

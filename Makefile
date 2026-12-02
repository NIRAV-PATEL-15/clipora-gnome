UUID := clipora@niravpatel15
DEST := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)

.PHONY: test check

test:
	gjs tests/logic_test.js

check:
	@for f in $$(find extension tests -name '*.js'); do node --check $$f || exit 1; done; echo "js syntax ok"

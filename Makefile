UUID := clipora@niravpatel15
DEST := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)

.PHONY: test check test-wayland install uninstall zip

test:
	gjs tests/logic_test.js
	gjs tests/store_test.js

check:
	@grep -q '<key name="toggle-clipora"' extension/schemas/*.gschema.xml || { echo "shortcut key must be named toggle-clipora: GNOME shortcut names are shared by all extensions (Authora uses toggle-menu)"; exit 1; }
	@for f in $$(find extension tests -name '*.js'); do node --check $$f || exit 1; done; echo "js syntax ok"

test-wayland:
	tests/wayland_smoke.sh

install:
	mkdir -p $(DEST)
	rsync -a --delete extension/ $(DEST)/
	glib-compile-schemas --strict $(DEST)/schemas
	@echo "Installed to $(DEST)."
	@echo "Load it: on X11 press Alt+F2, type r, Enter; on Wayland log out and back in."
	@echo "Then (first time only): gnome-extensions enable $(UUID)"

uninstall:
	rm -rf -- $(DEST)

zip:
	rm -rf -- build && mkdir -p build/pkg
	rsync -a extension/ build/pkg/
	glib-compile-schemas --strict build/pkg/schemas
	chmod -R go-w build/pkg
	cd build/pkg && zip -qr ../$(UUID).zip .
	@echo build/$(UUID).zip

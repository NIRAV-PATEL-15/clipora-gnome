'use strict';
// Small, consistent animations (compositor-side; never block).
const { Clutter } = imports.gi;
const MODE = Clutter.AnimationMode.EASE_OUT_QUAD;

function fadeIn(actor, duration = 180) {
    actor.opacity = 0;
    actor.translation_y = 6;
    actor.ease({ opacity: 255, translation_y: 0, duration, mode: MODE });
}

/** Briefly brighten a row to confirm a copy, then call done(). */
function flash(actor, done) {
    actor.add_style_pseudo_class('active');
    actor.ease({
        opacity: 160, duration: 120, mode: MODE,
        onComplete: () => actor.ease({
            opacity: 255, duration: 200, mode: MODE,
            onComplete: () => {
                actor.remove_style_pseudo_class('active');
                if (done)
                    done();
            },
        }),
    });
}

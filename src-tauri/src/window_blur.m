#import <AppKit/AppKit.h>

// Optional WindowServer entry points. An unavailable effect must leave the window usable.
extern int CGSMainConnectionID(void) __attribute__((weak_import));
extern int CGSSetWindowBackgroundBlurRadius(int connection, uint32_t window, int radius)
    __attribute__((weak_import));

int unbox_window_blur(NSWindow *window, int radius) {
    if (!CGSMainConnectionID || !CGSSetWindowBackgroundBlurRadius) return -1;
    return CGSSetWindowBackgroundBlurRadius(CGSMainConnectionID(), (uint32_t)window.windowNumber, radius);
}

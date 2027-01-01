// Checks the patched Linux host against a scripted compositor, which a thread plays over a socket.
// It speaks only what the host asks for, and the three kinds of desktop differ in one place: what
// they say to a request for a title bar. Build: see the Dockerfile. Exit 0 when all holds.
#include "linux/shell_linux.c"
#include <assert.h>
#include <sys/socket.h>

enum Desktop { NO_MANAGER, CLIENT_SIDE, SERVER_SIDE };

static UiGpu *const GPU = (UiGpu *)&(int){ 0 };
UiGpu *ui_gpu_create(const UiSurface *, uint32_t, uint32_t, float) { return GPU; }
void ui_gpu_resize(UiGpu *, uint32_t, uint32_t, float) {}
void ui_gpu_resize_px(UiGpu *, uint32_t, uint32_t, uint32_t, uint32_t, float) {}
void ui_gpu_retire_swapchain(UiGpu *) {}
uint32_t ui_gpu_max_dim(const UiGpu *) { return UI_MAX_IMAGE_DIM; }

typedef struct {
    int fd;
    enum Desktop desktop;
    _Atomic uint32_t answer;    // the decoration mode to answer with at the next sync
    _Atomic uint32_t op, serial, edge; // the last request about the window's frame
    _Atomic bool maximized;
    _Atomic bool vague; // maximise to 900x700, and leave the size to the app when restoring, as Weston does
} Peer;

static void send_event(int fd, uint32_t id, uint32_t op, const uint32_t *args, uint32_t n) {
    uint32_t msg[18] = { id, ((2u + n) * 4u) << 16 | op };
    assert(n <= 16u);
    if (n) memcpy(msg + 2, args, n * 4u);
    assert(write(fd, msg, (2u + n) * 4u) == (ssize_t)((2u + n) * 4u));
}

static void send_global(int fd, uint32_t registry, uint32_t name, const char *iface, uint32_t version) {
    uint32_t args[16] = { name, (uint32_t)strlen(iface) + 1u };
    memcpy(args + 2, iface, args[1]);
    uint32_t end = 2u + (args[1] + 3u) / 4u;
    args[end] = version;
    send_event(fd, registry, 0u, args, end + 1u);
}

static void *compositor(void *arg) {
    Peer *p = arg;
    uint32_t registry = 0, ids[6] = { 0 }, surface = 0, xdg = 0, top = 0, deco = 0, serial = 0;
    bool mapped = false;
    uint32_t head[2], a[64];
    while (recv(p->fd, head, sizeof(head), MSG_WAITALL) == (ssize_t)sizeof(head)) {
        uint32_t id = head[0], op = head[1] & 0xffffu, size = (head[1] >> 16) - 8u;
        assert(size <= sizeof(a));
        memset(a, 0, sizeof(a));
        assert(size == 0u || recv(p->fd, a, size, MSG_WAITALL) == (ssize_t)size);
        bool configure = false;
        if (id == 1u && op == WL_DISPLAY_SYNC) {
            uint32_t mode = atomic_exchange(&p->answer, 0u);
            if (mode != 0u && deco != 0u) {
                send_event(p->fd, deco, 0u, &mode, 1);
                send_event(p->fd, xdg, 0u, &(uint32_t){ ++serial }, 1);
            }
            send_event(p->fd, a[0], 0u, &(uint32_t){ 0 }, 1);
        } else if (id == 1u && op == WL_DISPLAY_GET_REGISTRY) {
            registry = a[0];
            send_global(p->fd, registry, 1, "wl_compositor", 4);
            send_global(p->fd, registry, 2, "xdg_wm_base", 1);
            send_global(p->fd, registry, 3, "wl_seat", 5);
            if (p->desktop != NO_MANAGER) send_global(p->fd, registry, 4, "zxdg_decoration_manager_v1", 1);
        } else if (id == registry && op == WL_REGISTRY_BIND) {
            assert(a[0] >= 1u && a[0] <= 4u);
            ids[a[0]] = a[size / 4u - 1u];
            if (a[0] == 3u) send_event(p->fd, ids[3], 0u, &(uint32_t){ WL_SEAT_CAPABILITY_POINTER }, 1);
        } else if (id == ids[1] && op == WL_COMPOSITOR_CREATE_SURFACE) {
            surface = a[0];
        } else if (id == ids[2] && op == XDG_WM_BASE_GET_XDG_SURFACE) {
            xdg = a[0];
        } else if (id == xdg && op == XDG_SURFACE_GET_TOPLEVEL) {
            top = a[0];
        } else if (id == ids[4] && op == ZXDG_DECORATION_MANAGER_V1_GET_TOPLEVEL_DECORATION) {
            deco = a[0];
        } else if (id == surface && op == WL_SURFACE_COMMIT && !mapped) {
            mapped = true;
            if (deco != 0u) send_event(p->fd, deco, 0u, &(uint32_t){ (uint32_t)p->desktop }, 1);
            configure = true;
        } else if (id == top && (op == XDG_TOPLEVEL_MOVE || op == XDG_TOPLEVEL_RESIZE)) {
            assert(a[0] == ids[3]);
            atomic_store(&p->serial, a[1]);
            atomic_store(&p->edge, a[2]);
            atomic_store(&p->op, op);
        } else if (id == top && op == XDG_TOPLEVEL_SET_MINIMIZED) {
            atomic_store(&p->op, op);
        } else if (id == top && (op == XDG_TOPLEVEL_SET_MAXIMIZED || op == XDG_TOPLEVEL_UNSET_MAXIMIZED)) {
            atomic_store(&p->maximized, op == XDG_TOPLEVEL_SET_MAXIMIZED);
            atomic_store(&p->op, op);
            configure = true;
        } else if (id == top && (op == XDG_TOPLEVEL_SET_FULLSCREEN || op == XDG_TOPLEVEL_UNSET_FULLSCREEN)) {
            uint32_t full[] = { 400, 300, 4, XDG_TOPLEVEL_STATE_FULLSCREEN };
            send_event(p->fd, top, 0u, op == XDG_TOPLEVEL_SET_FULLSCREEN ? full : (uint32_t[]){ 400, 300, 0 },
                op == XDG_TOPLEVEL_SET_FULLSCREEN ? 4 : 3);
            send_event(p->fd, xdg, 0u, &(uint32_t){ ++serial }, 1);
        }
        if (configure) {
            // Unless vague, the size never changes, so only the frame can be the reason for a repaint.
            bool max = atomic_load(&p->maximized), vague = atomic_load(&p->vague);
            if (vague && !max) send_event(p->fd, top, 0u, (uint32_t[]){ 0, 0, 0 }, 3);
            else if (vague) send_event(p->fd, top, 0u, (uint32_t[]){ 900, 700, 4, XDG_TOPLEVEL_STATE_MAXIMIZED }, 4);
            else if (max) send_event(p->fd, top, 0u, (uint32_t[]){ 400, 300, 4, XDG_TOPLEVEL_STATE_MAXIMIZED }, 4);
            else send_event(p->fd, top, 0u, (uint32_t[]){ 400, 300, 0 }, 3);
            send_event(p->fd, xdg, 0u, &(uint32_t){ ++serial }, 1);
        }
    }
    return NULL;
}

static LinuxShell s;
static uint64_t h;
static Peer peer;
static pthread_t thread;

static void sync_up(void) { assert(wl_display_roundtrip(s.wl_dpy) >= 0 && !s.dead); }

static void start(enum Desktop desktop) {
    int sv[2];
    char fd[16];
    assert(socketpair(AF_UNIX, SOCK_STREAM, 0, sv) == 0);
    snprintf(fd, sizeof(fd), "%d", sv[0]);
    assert(setenv("WAYLAND_SOCKET", fd, 1) == 0);
    peer = (Peer){ .fd = sv[1], .desktop = desktop };
    assert(pthread_create(&thread, NULL, compositor, &peer) == 0);
    s = (LinuxShell){ .w_pt = 400u, .h_pt = 300u, .title = "Probe", .wake_fds = { -1, -1 } };
    pthread_mutex_init(&s.mu, NULL);
    ui_shell_core_init(&s.core, true);
    assert(open_wayland(&s));
    sync_up();
    h = ui_host_table_alloc(&g_shells, &s);
    assert(h != 0uLL);
}

static void stop(void) {
    (void)ui_host_table_release(&g_shells, h, NULL);
    teardown_wayland(&s);
    assert(pthread_join(thread, NULL) == 0);
    close(peer.fd);
    pthread_mutex_destroy(&s.mu);
}

// The next event of this kind, dropping those before it; zero when there is none.
static HostEvent next_event(uint32_t kind) {
    while (s.head != s.tail) {
        HostEvent ev = s.inbox[s.head % INBOX_CAP];
        s.head++;
        if (ev.kind == kind) return ev;
    }
    return (HostEvent){ 0 };
}

static void point(double x, double y) { ptr_l.motion(&s, s.wl_ptr, 0, wl_fixed_from_double(x), wl_fixed_from_double(y)); }
static void button(uint32_t serial, uint32_t state) { ptr_l.button(&s, s.wl_ptr, serial, 0, 0x110u, state); }
static uint32_t asked(void) { sync_up(); return atomic_exchange(&peer.op, 0u); }

static void check_bar(void) {
    assert(blood_linux_frame(h, 0) == UI_FRAME_APP);
    // A press in the middle reaches the app, which starts the move with that press.
    point(200, 20);
    button(71, WL_POINTER_BUTTON_STATE_PRESSED);
    assert(next_event(EV_DOWN).kind == EV_DOWN);
    assert(blood_linux_frame(h, 1) == 1uLL);
    assert(asked() == XDG_TOPLEVEL_MOVE && atomic_load(&peer.serial) == 71u);
    // The desktop keeps the release, so the host ends the press. Without one there is no move.
    assert(next_event(EV_UP).kind == EV_UP && s.ptr_buttons == 0u);
    assert(blood_linux_frame(h, 1) == 0uLL && asked() == 0u);

    // Every edge and corner resizes, and the app does not see the press.
    const struct { double x, y; uint32_t edge; } edges[] = {
        { 200, 2, 1 }, { 200, 298, 2 }, { 2, 150, 4 }, { 2, 2, 5 }, { 2, 298, 6 },
        { 398, 150, 8 }, { 398, 2, 9 }, { 398, 298, 10 },
    };
    for (uint32_t i = 0; i < 8u; i++) {
        point(edges[i].x, edges[i].y);
        button(80u + i, WL_POINTER_BUTTON_STATE_PRESSED);
        assert(asked() == XDG_TOPLEVEL_RESIZE);
        assert(atomic_load(&peer.serial) == 80u + i && atomic_load(&peer.edge) == edges[i].edge);
        assert(next_event(EV_DOWN).kind == 0u && s.ptr_buttons == 0u);
    }

    // Maximise, redraw, no edges, and back.
    s.repaint_pending = false;
    assert(blood_linux_frame(h, 2) == 1uLL && asked() == XDG_TOPLEVEL_SET_MAXIMIZED);
    sync_up();
    assert(blood_linux_frame(h, 0) == (UI_FRAME_APP | UI_FRAME_MAX) && s.repaint_pending);
    point(200, 2);
    button(90, WL_POINTER_BUTTON_STATE_PRESSED);
    assert(asked() == 0u && next_event(EV_DOWN).kind == EV_DOWN);
    button(91, WL_POINTER_BUTTON_STATE_RELEASED);
    assert(blood_linux_frame(h, 2) == 1uLL && asked() == XDG_TOPLEVEL_UNSET_MAXIMIZED);
    sync_up();
    assert(blood_linux_frame(h, 0) == UI_FRAME_APP);

    // A desktop that does not say which size to go back to gets the old one.
    atomic_store(&peer.vague, true);
    assert(blood_linux_frame(h, 2) == 1uLL && asked() == XDG_TOPLEVEL_SET_MAXIMIZED);
    sync_up();
    assert(s.w_pt == 900u && s.h_pt == 700u);
    assert(blood_linux_frame(h, 2) == 1uLL && asked() == XDG_TOPLEVEL_UNSET_MAXIMIZED);
    sync_up();
    assert(s.w_pt == 400u && s.h_pt == 300u);
    atomic_store(&peer.vague, false);

    assert(blood_linux_frame(h, 3) == 1uLL && asked() == XDG_TOPLEVEL_SET_MINIMIZED);
    (void)next_event(EV_QUIT);
    assert(blood_linux_frame(h, 4) == 1uLL && next_event(EV_QUIT).kind == EV_QUIT);
    assert(blood_linux_frame(h, 5) == 0uLL);

    // Fullscreen has no bar.
    assert(wayland_toggle_fullscreen(&s) == 1uLL);
    sync_up();
    assert(blood_linux_frame(h, 0) == 0uLL);
    assert(wayland_toggle_fullscreen(&s) == 1uLL);
    sync_up();
    assert(blood_linux_frame(h, 0) == UI_FRAME_APP);
}

static void check_no_bar(void) {
    assert(blood_linux_frame(h, 0) == 0uLL);
    point(2, 2);
    button(99, WL_POINTER_BUTTON_STATE_PRESSED);
    assert(asked() == 0u && next_event(EV_DOWN).kind == EV_DOWN);
    button(100, WL_POINTER_BUTTON_STATE_RELEASED);
}

static void switch_to(enum Desktop desktop) {
    s.repaint_pending = false;
    atomic_store(&peer.answer, (uint32_t)desktop);
    sync_up();
    sync_up();
    assert(s.repaint_pending);
}

int main(void) {
    start(NO_MANAGER);
    check_bar();
    stop();
    puts("no decoration manager: the app draws the bar");

    start(CLIENT_SIDE);
    check_bar();
    switch_to(SERVER_SIDE);
    check_no_bar();
    stop();
    puts("client side: the app draws the bar, until the desktop takes over");

    start(SERVER_SIDE);
    check_no_bar();
    switch_to(CLIENT_SIDE);
    check_bar();
    stop();
    puts("server side: no bar, until the desktop leaves it to the app");

    assert(blood_linux_frame(h, 0) == 0uLL && blood_linux_frame(0uLL, 2) == 0uLL);
    return 0;
}

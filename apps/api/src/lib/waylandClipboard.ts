/**
 * Pure-stdlib Python 3 helper that talks directly to the Wayland compositor via
 * `ext_data_control_manager_v1` or `zwlr_data_control_manager_v1` so we can
 * offer multiple MIME types simultaneously (e.g. `text/uri-list` + `text/plain`),
 * which `wl-copy` does not support in a single invocation.
 *
 * Reads a JSON object `{ [mimeType]: utf8String }` from stdin, registers the
 * selection, waits for a compositor roundtrip, then forks into the background
 * to serve paste requests until another client takes over the clipboard.
 */
export const WAYLAND_MULTI_MIME_COPY_SCRIPT = `
import array, json, os, select, socket, struct, sys

def pad4(n):
    return (n + 3) & ~3

def pack_str(s):
    b = s.encode("utf-8") + b"\\0"
    return struct.pack("<I", len(b)) + b + b"\\0" * (pad4(len(b)) - len(b))

def send_msg(sock, obj_id, opcode, payload=b""):
    size = 8 + len(payload)
    sock.sendall(struct.pack("<II", obj_id, (size << 16) | opcode) + payload)

def recv_chunk(sock):
    data, ancdata, _, _ = sock.recvmsg(65536, socket.CMSG_SPACE(64 * 4))
    fds = []
    for level, ctype, cdata in ancdata:
        if level == socket.SOL_SOCKET and ctype == socket.SCM_RIGHTS:
            arr = array.array("i")
            arr.frombytes(cdata[: len(cdata) - (len(cdata) % arr.itemsize)])
            fds.extend(arr)
    return data, fds

def parse_events(buf):
    events = []
    offset = 0
    while len(buf) - offset >= 8:
        obj_id, size_op = struct.unpack_from("<II", buf, offset)
        size = size_op >> 16
        opcode = size_op & 0xFFFF
        if size < 8 or len(buf) - offset < size:
            break
        events.append((obj_id, opcode, bytes(buf[offset + 8 : offset + size])))
        offset += size
    if offset:
        del buf[:offset]
    return events

def write_offer(offers, ev, fds):
    str_len = struct.unpack_from("<I", ev, 0)[0]
    mime = ev[4 : 4 + str_len - 1].decode("utf-8", "replace")
    fd = fds.pop(0) if fds else -1
    if fd >= 0:
        try:
            view = memoryview(offers.get(mime, b""))
            while view:
                written = os.write(fd, view)
                view = view[written:]
        except OSError:
            pass
        finally:
            os.close(fd)

def main():
    raw = json.loads(sys.stdin.read())
    offers = {k: v.encode("utf-8") for k, v in raw.items() if isinstance(v, str)}
    if not offers:
        sys.exit(1)

    xdg = os.environ.get("XDG_RUNTIME_DIR", "")
    disp = os.environ.get("WAYLAND_DISPLAY", "wayland-0")
    sock_path = disp if os.path.isabs(disp) else os.path.join(xdg, disp)

    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    sock.connect(sock_path)

    next_id = 2
    def alloc_id():
        nonlocal next_id
        i = next_id
        next_id += 1
        return i

    reg_id = alloc_id()
    sync_id = alloc_id()
    send_msg(sock, 1, 1, struct.pack("<I", reg_id))
    send_msg(sock, 1, 0, struct.pack("<I", sync_id))

    buf = bytearray()
    fds = []
    globs = {}
    done = False
    while not done:
        chunk, new_fds = recv_chunk(sock)
        if not chunk:
            sys.exit(2)
        buf.extend(chunk)
        fds.extend(new_fds)
        for obj_id, opcode, ev in parse_events(buf):
            if obj_id == reg_id and opcode == 0:
                name, slen = struct.unpack_from("<II", ev, 0)
                iface = ev[8 : 8 + slen - 1].decode("utf-8", "replace")
                ver = struct.unpack_from("<I", ev, 8 + pad4(slen))[0]
                globs[iface] = (name, ver)
            elif obj_id == sync_id and opcode == 0:
                done = True

    mgr_iface = next(
        (c for c in ("ext_data_control_manager_v1", "zwlr_data_control_manager_v1") if c in globs),
        None,
    )
    if "wl_seat" not in globs or not mgr_iface:
        sys.exit(3)

    seat_name, seat_ver = globs["wl_seat"]
    mgr_name, mgr_ver = globs[mgr_iface]
    seat_id = alloc_id()
    mgr_id = alloc_id()
    send_msg(sock, reg_id, 0, struct.pack("<I", seat_name) + pack_str("wl_seat") + struct.pack("<II", min(seat_ver, 1), seat_id))
    send_msg(sock, reg_id, 0, struct.pack("<I", mgr_name) + pack_str(mgr_iface) + struct.pack("<II", min(mgr_ver, 1), mgr_id))

    src_id = alloc_id()
    dev_id = alloc_id()
    send_msg(sock, mgr_id, 0, struct.pack("<I", src_id))
    send_msg(sock, mgr_id, 1, struct.pack("<II", dev_id, seat_id))

    for mime in offers:
        send_msg(sock, src_id, 0, pack_str(mime))

    send_msg(sock, dev_id, 0, struct.pack("<I", src_id))
    sync2_id = alloc_id()
    send_msg(sock, 1, 0, struct.pack("<I", sync2_id))

    done2 = False
    cancelled = False
    while not done2:
        chunk, new_fds = recv_chunk(sock)
        if not chunk:
            sys.exit(4)
        buf.extend(chunk)
        fds.extend(new_fds)
        for obj_id, opcode, ev in parse_events(buf):
            if obj_id == sync2_id and opcode == 0:
                done2 = True
            elif obj_id == src_id and opcode == 0:
                write_offer(offers, ev, fds)
            elif obj_id == src_id and opcode == 1:
                cancelled = True

    if cancelled:
        sys.exit(0)

    if os.fork() > 0:
        os._exit(0)

    os.setsid()
    devnull = os.open(os.devnull, os.O_RDWR)
    for fd_num in (0, 1, 2):
        try:
            os.dup2(devnull, fd_num)
        except OSError:
            pass
    if devnull > 2:
        os.close(devnull)

    while True:
        r, _, _ = select.select([sock], [], [])
        if not r:
            continue
        chunk, new_fds = recv_chunk(sock)
        if not chunk:
            break
        buf.extend(chunk)
        fds.extend(new_fds)
        for obj_id, opcode, ev in parse_events(buf):
            if obj_id == src_id and opcode == 0:
                write_offer(offers, ev, fds)
            elif obj_id == src_id and opcode == 1:
                sys.exit(0)

if __name__ == "__main__":
    main()
`.trim();

export function buildLinuxMultiMimePayload(
  uriList: string,
  text: string
): Record<string, string> {
  return {
    "text/uri-list": uriList,
    "text/plain;charset=utf-8": text,
    "text/plain": text,
    UTF8_STRING: text,
  };
}

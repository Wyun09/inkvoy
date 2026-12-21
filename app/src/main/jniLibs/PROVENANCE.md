# Native Shared Libraries (`jniLibs/arm64-v8a`) Provenance

This manifest documents the prebuilt `arm64-v8a` native binaries bundled in Inkvoy APKs along with their exact SHA-256 checksums for supply-chain transparency.

| Binary | Size (bytes) | SHA-256 | Upstream Source | License | Role |
| --- | ---: | --- | --- | --- | --- |
| `libandroid-shmem.so` | 14,432 | `84475798e07c8174dbbfaec70a827fdb02f19ffa69a589380c13e7507fd0e731` | Termux libandroid-shmem | Apache-2.0 | POSIX shared memory emulation on Android |
| `libproot.so` | 247,488 | `0df9240e08015aa7f5194c32b3fe5d9c8a8ea16dfb895ccafb65847a7f392c7d` | Termux proot | GPL-2.0-or-later | Optional chroot/mount-bind fallback binary |
| `libproot_loader.so` | 18,136 | `cbdef0e652c2b78af25d867e1719fdebbb0915e25aae2dd35b3b5c1835f6b551` | Termux proot | GPL-2.0-or-later | PRoot ELF loader helper |
| `libtalloc.so` | 33,592 | `160d39bc0d7ed946f22310d1d6f20addda21b02b0972dffe929fe49951543941` | Samba talloc (via Termux) | LGPL-3.0-or-later | Hierarchical memory pool library used by proot |
| `libtermux.so` | 16,256 | `937c85da731e3a8b1b0bb66a3ccfaca8d66d48ef1cde3b1962e9d18b97072852` | Termux terminal-emulator JNI | GPL-3.0-only | PTY subprocess creation and window-size ioctl bridge |

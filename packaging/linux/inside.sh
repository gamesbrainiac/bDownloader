#!/usr/bin/env bash
# Runs inside the packaging image: /in has the program and the files to pack, /out takes the result.
set -euo pipefail
. /in/common.sh
version=$1
umask 022
export LC_ALL=C TZ=UTC

case $(od -An -j18 -N2 -tu2 /in/bdownloader | tr -d ' ') in
    62) arch=x86_64 deb_arch=amd64 ;;
    183) arch=aarch64 deb_arch=arm64 ;;
    *) die "the program is not a Linux x86-64 or arm64 program" ;;
esac

# Every shared library the program needs must have a dependency below (docs/findings/ui.md).
needed=$(readelf -d /in/bdownloader | sed -n 's/.*(NEEDED).*\[\(.*\)\]/\1/p')
for lib in $needed; do
    case $lib in
        libc.so.6 | libm.so.6 | libdl.so.2 | libpthread.so.0 | librt.so.1 | ld-linux-*) ;;
        libgcc_s.so.1 | libwayland-client.so.0 | libxcb.so.1 | libxcb-randr.so.0) ;;
        libxkbcommon.so.0 | libfreetype.so.6 | libharfbuzz.so.0 | libfontconfig.so.1) ;;
        libvulkan.so.1) ;;
        *) die "the program needs $lib, which no package dependency provides" ;;
    esac
done
glibc=$(readelf -V /in/bdownloader | grep -o 'GLIBC_[0-9.]*' | sort -uV | tail -n 1)
glibc=${glibc#GLIBC_}
[ -n "$glibc" ] || die "the program names no glibc version"

# In package versions a pre-release sorts before its release with "~".
pkg_version=${version/-/\~}
mark=$(test_mark)
work=$(mktemp -d)

# The files of an installed package, used by all four formats.
root=$work/root
install -Dm755 /in/bdownloader "$root/usr/bin/bdownloader"
install -Dm644 /in/bdownloader.desktop "$root/usr/share/applications/bdownloader.desktop"
install -Dm644 /in/icon.svg "$root/usr/share/icons/hicolor/scalable/apps/bdownloader.svg"
mkdir -p "$root/usr/share/licenses/bdownloader"
cp -R /in/licenses/. "$root/usr/share/licenses/bdownloader/"
chmod -R u=rwX,go=rX "$root"

settle() { find "$1" -exec touch -h -d "@$SOURCE_DATE_EPOCH" {} +; }
settle "$root"

# 7-Zip unpacks 7z, RAR and archives in volumes. The app works without it, so both packages only recommend it:
# 7zip on Debian and Ubuntu, p7zip-full where that is older; 7zip on Fedora, p7zip-plugins before.
# .deb. No maintainer scripts: nothing of ours runs as root.
deb=$work/deb
cp -a "$root" "$deb"
mkdir "$deb/DEBIAN"
cat > "$deb/DEBIAN/control" <<CONTROL
Package: bdownloader
Version: $pkg_version
Architecture: $deb_arch
Maintainer: bDownloader contributors <noreply@bdownloader.invalid>
Installed-Size: $(du -sk "$root" | cut -f1)
Depends: libc6 (>= $glibc), ca-certificates, libgcc-s1, libwayland-client0, libxcb1, libxcb-randr0, libxkbcommon0, libfreetype6, libharfbuzz0b, libfontconfig1, libvulkan1, mesa-vulkan-drivers | vulkan-icd, fonts-dejavu-core | fonts-liberation | fonts-noto-core
Recommends: 7zip | p7zip-full
Section: net
Priority: optional
Description: download manager
 bDownloader is a desktop download manager.
CONTROL
settle "$deb"
deb_file=/out/bdownloader_${version}_${deb_arch}${mark}.deb
dpkg-deb --root-owner-group --build "$deb" "$deb_file" >/dev/null

# .rpm
cat > "$work/bdownloader.spec" <<SPEC
%global __os_install_post %{nil}
%global debug_package %{nil}
%global _build_id_links none
Name: bdownloader
Version: $pkg_version
Release: 1
Summary: Download manager
License: MIT
AutoReqProv: no
Requires: glibc >= $glibc
Requires: libgcc, libwayland-client, libxcb, libxkbcommon, freetype, harfbuzz, fontconfig
Requires: vulkan-loader, mesa-vulkan-drivers, ca-certificates
Requires: (dejavu-sans-fonts or liberation-sans-fonts or google-noto-sans-fonts)
Recommends: (7zip or p7zip-plugins)

%description
bDownloader is a desktop download manager.

%install
cp -a "$root/." "%{buildroot}/"

%files
/usr/bin/bdownloader
/usr/share/applications/bdownloader.desktop
/usr/share/icons/hicolor/scalable/apps/bdownloader.svg
%license /usr/share/licenses/bdownloader
SPEC
rpmbuild -bb --quiet --target "$arch-linux" \
    --define "_topdir $work/rpm" --define "_buildhost reproducible" \
    --define "use_source_date_epoch_as_buildtime 1" --define "clamp_mtime_to_source_date_epoch 1" \
    "$work/bdownloader.spec" >/dev/null
rpm_file=/out/bdownloader-${version}-1.${arch}${mark}.rpm
cp "$work/rpm/RPMS/$arch/"*.rpm "$rpm_file"

# AppImage. It bundles no system libraries: it needs the same ones as the packages.
appdir=$work/AppDir
cp -a "$root" "$appdir"
ln -s usr/bin/bdownloader "$appdir/AppRun"
# The AppImage has one part more: its start.
cp /in/appimage-runtime.txt "$appdir/usr/share/licenses/bdownloader/"
[ ! -f "$appdir/usr/share/licenses/bdownloader/bundled.txt" ] ||
    printf 'AppImage runtime\tappimage-runtime.txt\n' >>"$appdir/usr/share/licenses/bdownloader/bundled.txt"
cp /in/bdownloader.desktop "$appdir/bdownloader.desktop"
cp /in/icon.svg "$appdir/bdownloader.svg"
ln -s bdownloader.svg "$appdir/.DirIcon"
settle "$appdir"
# mksquashfs takes all times from SOURCE_DATE_EPOCH.
mksquashfs "$appdir" "$work/fs.squashfs" -root-owned -noappend -no-xattrs -comp zstd -quiet -no-progress
appimage=/out/bdownloader-${version}-${arch}${mark}.AppImage
cat "/opt/appimage/runtime-$arch" "$work/fs.squashfs" > "$appimage"
chmod 755 "$appimage"

# .tar.gz: the same files under one folder, to unpack anywhere.
name=bdownloader-${version}-linux-${arch}${mark}
cp -a "$root/usr" "$work/$name"
cpu_need=
# The release is built for x86-64-v2 (packaging/app).
[ "$arch" != x86_64 ] || cpu_need=", on an x86-64 processor of about 2009 or later (x86-64-v2: SSE4.2 and POPCNT)"
cat > "$work/$name/README.txt" <<README
bDownloader $version for Linux $arch. Start it with bin/bdownloader. To remove it, delete this folder.
It needs:
- Linux with glibc $glibc or newer$cpu_need
- a Wayland or X11 session
- a Vulkan driver with libvulkan.so.1 (Mesa's software driver is enough)
- libwayland-client, libxcb, libxcb-randr, libxkbcommon, libfreetype, libharfbuzz, libfontconfig, libgcc_s
- one font, and the system's CA certificates
README
settle "$work/$name"
tar -C "$work" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$SOURCE_DATE_EPOCH" \
    --format=gnu -cf - "$name" | gzip -n -9 > "/out/$name.tar.gz"

# What each finished file holds, not only what went into it.
licences=$(licences_to_check usr/share/licenses/bdownloader)
checked=0
unpack() { rm -rf "$work/unpacked" && mkdir "$work/unpacked"; }
unpack && dpkg-deb -x "$deb_file" "$work/unpacked"
bash /in/check.sh "$work/unpacked" "$licences" || checked=1
unpack && rpm2archive - <"$rpm_file" | tar -xz -C "$work/unpacked"
bash /in/check.sh "$work/unpacked" "$licences" || checked=1
unpack && unsquashfs -quiet -no-progress -offset "$(stat -c %s "/opt/appimage/runtime-$arch")" -d "$work/unpacked/all" "$appimage"
bash /in/check.sh "$work/unpacked/all" "$licences" || checked=1
unpack && tar -xzf "/out/$name.tar.gz" -C "$work/unpacked"
bash /in/check.sh "$work/unpacked/$name" "${licences#usr/}" || checked=1
if [ $checked != 0 ]; then
    rm -f "$deb_file" "$rpm_file" "$appimage" "/out/$name.tar.gz"
    die "the packages did not pass the check"
fi
checksum "$deb_file" "$rpm_file" "$appimage" "/out/$name.tar.gz"
rm -rf "$work"
ls -l /out

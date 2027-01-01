#!/usr/bin/env bash
# Writes suffixes.blood from the Public Suffix List, at the commit below. Needs Git and a network.
#
#   pkg/pluginstore/suffixes.sh
#
# To update the list, change the commit, here and in packaging/licences/public-suffix-list.txt, and run this again. A commit's id is the checksum of its content.
# publicsuffix.org serves the same list, but only its newest version.
set -euo pipefail
commit=fb7b2f6c14cfb03225337305b59adbc9a0fadc1e # 23 December 2026
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git init -q "$work"
git -C "$work" fetch -q --depth 1 https://github.com/publicsuffix/list "$commit"
list() { git -C "$work" show "$commit:public_suffix_list.dat"; }
{
    cat <<BLOOD
// Written by suffixes.sh from https://github.com/publicsuffix/list at commit
// $commit. Do not edit: run it again.
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
namespace bd.pluginstore

/// The rules of the Public Suffix List that have a dot: one on each line, and sorted. Names without a dot are refused
/// anyway. A name that is not in ASCII is as it is in DNS.
const SUFFIXES: str = """
BLOOD
    list | node -e '
        const { domainToASCII } = require("node:url");
        const rules = require("node:fs").readFileSync(0, "utf8").split("\n")
            .map((line) => line.split(/\s/)[0]).filter((rule) => rule && !rule.startsWith("//") && rule.includes("."));
        const ascii = (rule) => {
            const [, mark, name] = /^(!|\*\.)?(.*)$/.exec(rule);
            const dns = domainToASCII(name);
            if (!/^[a-z0-9.-]+$/.test(dns)) throw new Error(`a rule that is no name: ${rule}`);
            return (mark ?? "") + dns;
        };
        console.log([...new Set(rules.map(ascii))].sort().join("\n"));'
    echo '"""'
} >"$work/suffixes.blood"
mv "$work/suffixes.blood" "$here/suffixes.blood"

#!/bin/sh
# Makes throwaway certificates in $1. The CA keys never leave this container.
set -eu
out=$1
cd "$(mktemp -d)"
cat > req.cnf <<'CNF'
[req]
distinguished_name=dn
[dn]
[ca]
basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,cRLSign
CNF
good='DNS:localhost,DNS:fakehost,DNS:tls,DNS:alert40,IP:127.0.0.1'
ca() { openssl req -x509 -newkey rsa:2048 -nodes -keyout "$1.key" -out "$1.crt" -days 30 -subj "/CN=$1" \
    -config req.cnf -extensions ca 2>/dev/null; }
leaf() { # name ca names
    openssl req -newkey rsa:2048 -nodes -keyout "$1.key" -out "$1.csr" -subj "/CN=$1" -config req.cnf 2>/dev/null
    printf 'subjectAltName=%s\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nbasicConstraints=critical,CA:FALSE\n' "$3" > "$1.ext"
}
sign() { # name ca
    openssl x509 -req -in "$1.csr" -CA "$2.crt" -CAkey "$2.key" -CAcreateserial -out "$1.crt" -days 10 -extfile "$1.ext" 2>/dev/null
}
ca testca
ca otherca
leaf good testca "$good"; sign good testca
leaf unknown otherca "$good"; sign unknown otherca
leaf wronghost testca DNS:other.test; sign wronghost testca
leaf expired testca "$good"
: > index.txt; echo 01 > serial
printf '[ca]\ndefault_ca=d\n[d]\ndatabase=index.txt\nserial=serial\nnew_certs_dir=.\ndefault_md=sha256\npolicy=p\n[p]\ncommonName=supplied\n' > ca.cnf
openssl ca -batch -config ca.cnf -cert testca.crt -keyfile testca.key -in expired.csr -out expired.crt -notext \
    -startdate 20200101000000Z -enddate 20200201000000Z -extfile expired.ext 2>/dev/null
for n in good unknown wronghost expired; do cat "$n.crt" "$n.key" > "$out/$n.pem"; done
cp testca.crt "$out/ca.pem"
chmod 644 "$out"/*.pem

# The image of the outbound-traffic test (tools/privacy). Built from the development image, offline.
FROM bdownloader-dev
USER root
COPY watch.c dns.mjs /opt/privacy/
RUN clang -O1 -Wall -Werror -o /opt/privacy/watch /opt/privacy/watch.c
USER dev

# syntax=docker/dockerfile:1
# The desktop that both programs open their window in: the one of docker/window (ubuntu, Xvfb, Mesa's drawing in
# software), with the Java that docker/jdownloader runs JDownloader with, and Node.js for the stand-in. ./build makes
# bd-window-desktop first. The Ubuntu packages are the libraries that Java's windows need, a small system tray, and what
# asks the X server whether the tray is there.
FROM node@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS node
FROM eclipse-temurin@sha256:29a28010cbba870b62ada5c495c258393aef8476c9ba886059de4901024bbd6b AS java
FROM bd-window-desktop
ARG APT_HTTPS=0
RUN --mount=type=secret,id=ca,mode=0444 APT_HTTPS=$APT_HTTPS apt-add libxext6 libxrender1 libxtst6 libxi6 stalonetray python3-xlib
COPY --from=java /opt/java/openjdk /opt/java/openjdk
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV JAVA_HOME=/opt/java/openjdk PATH=/opt/java/openjdk/bin:/usr/local/bin:/usr/bin:/bin

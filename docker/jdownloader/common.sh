# Shared by install.sh and run.sh. Exact versions: change them only with a task for it.
JD_JAR_URL=https://installer.jdownloader.org/JDownloader.jar
JD_JAR_SHA256=b288c25b308e29aa203a8b1ccd5ae50ab00752a628d86c79087864aaf7d33a0d
JD_JAVA_IMAGE=eclipse-temurin@sha256:29a28010cbba870b62ada5c495c258393aef8476c9ba886059de4901024bbd6b

# jd_container <name> <folder> <network> <command> [docker run arguments...]
# Starts JDownloader's folder in a container, as the calling user and without any right.
jd_container() {
    local name=$1 folder=$2 network=$3 command=$4
    shift 4
    docker run -d --init --name "$name" --network "$network" --user "$(id -u):$(id -g)" \
        --cap-drop ALL --security-opt no-new-privileges --memory 1500m \
        -v "$folder:/jd" -w /jd -e HOME=/jd/home \
        -e JAVA_TOOL_OPTIONS='-Xmx600m -Djava.awt.headless=true' \
        "$@" "$JD_JAVA_IMAGE" sh -c "$command" >/dev/null
}

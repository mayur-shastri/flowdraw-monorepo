#!/usr/bin/env bash
# Sourced by release.sh under the existing Compose project lock.
redis_aof_ready() {
    local info
    info=$(docker exec "$1" redis-cli --raw INFO persistence) || return 1
    info=${info//$'\r'/}
    for field in loading:0 aof_enabled:1 aof_rewrite_in_progress:0 aof_rewrite_scheduled:0 aof_last_bgrewrite_status:ok aof_last_write_status:ok; do
        grep -Fxq "$field" <<< "$info" || return 1
    done
}

wait_for_redis_aof() {
    local attempt
    for (( attempt=0; attempt<90; attempt++ )); do
        redis_aof_ready "$1" && return 0
        sleep 2
    done
    return 1
}

redis_volume() {
    docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$1"
}

# An empty result means the server passed the runtime and mount checks.
redis_preflight_error() {
    local container=$1 setting name actual
    if [[ -z "$container" ]]; then printf '%s\n' 'Authoritative Redis is not running'; return; fi
    for setting in appendonly:yes appendfsync:everysec maxmemory-policy:noeviction; do
        name=${setting%:*}
        if ! actual=$(docker exec "$container" redis-cli --raw CONFIG GET "$name"); then
            printf '%s\n' 'Cannot verify authoritative Redis settings'; return
        fi
        if [[ "$actual" != "$(printf '%s\n%s' "$name" "${setting#*:}")" ]]; then
            printf 'Authoritative Redis requires %s\n' "$setting"; return
        fi
    done
    if [[ $(redis_volume "$container") != "$FLOWDRAW_REDIS_VOLUME" ]]; then
        printf '%s\n' 'Authoritative Redis requires the named persistent /data volume'
    fi
}

ensure_authoritative_redis() (
    # Exit from this subshell on error even when the release caller checks our status.
    local container volume running image command archive ready pending prepared target_users error
    local target selected snapshot_policy source= resume_old=false
    ready="$history/$project.redis-ready"
    container=$("${base[@]}" ps --all --quiet redis) || exit 1
    target=$(docker volume inspect --format '{{.Name}}' "$FLOWDRAW_REDIS_VOLUME" 2>/dev/null) || target=
    if [[ -n "$container" ]]; then
        volume=$(redis_volume "$container") || exit 1
        running=$(docker inspect --format '{{.State.Running}}' "$container") || exit 1
        command=$(docker inspect --format '{{join .Config.Cmd " "}}' "$container") || exit 1
        if [[ "$running" != true && "$volume" == "$FLOWDRAW_REDIS_VOLUME" ]]; then
            docker start "$container" >/dev/null || exit 1
            running=true
        fi
        if [[ "$running" == true && "$volume" == "$FLOWDRAW_REDIS_VOLUME" &&
              " $command " == *" --appendonly yes "* && " $command " == *" --appendfsync everysec "* &&
              " $command " == *" --maxmemory-policy noeviction "* ]]; then
            error=$(redis_preflight_error "$container")
            if [[ -z "$error" ]] && wait_for_redis_aof "$container"; then
                printf 'FLOWDRAW_REDIS_MIGRATION=up_to_date\n'
                exit 0
            fi
        fi
    elif [[ -z "$target" || ! -s "$ready" ]]; then
        printf '%s\n' 'Cannot locate the original Redis container or a staged data migration.' >&2
        exit 1
    else
        # A previous attempt may have staged data and failed after replacing
        # the old container. Never bootstrap an empty replacement in that case.
        source=$(cat "$ready") || exit 1
        [[ "$source" =~ ^[0-9a-f]{64}$ ]] || exit 1
        image=$(docker image inspect --format '{{.Id}}' "$("${base[@]}" config --images redis | tail -1)") || exit 1
        docker run --rm --network none --user 0 --entrypoint sh \
            --mount "type=volume,source=$FLOWDRAW_REDIS_VOLUME,target=/target,readonly" "$image" -ec '
                [ "$(cat /target/.flowdraw-redis-copy)" = "$1" ]
                [ -s /target/appendonlydir/appendonly.aof.manifest ]
            ' sh "$source" || exit 1
    fi

    local redis_compose=("${base[@]}" -f "$tools/compose.redis-authority.yml")
    "${redis_compose[@]}" config --quiet || exit 1

    if [[ -n "$container" && "$volume" != "$FLOWDRAW_REDIS_VOLUME" ]]; then
        source=$(docker inspect --format '{{.Id}}' "$container") || exit 1
        [[ "$source" =~ ^[0-9a-f]{64}$ ]] || exit 1
        image=$(docker inspect --format '{{.Image}}' "$container") || exit 1
        archive="$history/$project.redis.$source.tar"
        prepared="$history/$project.redis.$source.aof-ready"
        pending="$archive.pending"

        # Prevent a later retry from overwriting Redis data once a container has used this volume.
        if [[ -n "$target" ]]; then
            target_users=$(docker ps -aq --filter "volume=$FLOWDRAW_REDIS_VOLUME") || exit 1
            if [[ -n "$target_users" ]]; then
                printf '%s\n' 'The target Redis volume already belongs to a container. Review recovery before retrying.' >&2
                exit 1
            fi
        else
            docker volume create "$FLOWDRAW_REDIS_VOLUME" >/dev/null || exit 1
        fi
        # Refuse a foreign volume before changing or stopping the existing Redis.
        docker run --rm --network none --user 0 --entrypoint sh \
            --mount "type=volume,source=$FLOWDRAW_REDIS_VOLUME,target=/target" "$image" -ec '
                marker=/target/.flowdraw-redis-copy
                if [ -f "$marker" ]; then [ "$(cat "$marker")" = "$1" ]; else
                    [ -z "$(ls -A /target)" ]
                fi
            ' sh "$source" || exit 1

        if [[ "$running" == true ]]; then
            # Generate the initial AOF from the live dataset, including writes made
            # since the last RDB snapshot. An ordinary SIGTERM then flushes the AOF.
            selected=$(docker exec "$container" redis-cli --raw CONFIG GET appendonly) || exit 1
            case "$selected" in
                $'appendonly\nyes') ;;
                $'appendonly\nno')
                    [[ $(docker exec "$container" redis-cli --raw CONFIG SET appendonly yes) == OK ]] || exit 1
                    ;;
                *) exit 1 ;;
            esac
            wait_for_redis_aof "$container" || exit 1
            # The legacy command may still boot from RDB if a failed copy restarts it.
            # Ensure graceful shutdown writes an up-to-date RDB as well as flushing AOF.
            snapshot_policy=$(docker exec "$container" redis-cli --raw CONFIG GET save) || exit 1
            case "$snapshot_policy" in
                save) [[ $(docker exec "$container" redis-cli --raw CONFIG SET save "60 1") == OK ]] || exit 1 ;;
                $'save
'*) ;;
                *) exit 1 ;;
            esac
            : > "$prepared" || exit 1
            rm -f -- "$archive" || exit 1
        elif [[ ! -f "$prepared" ]]; then
            printf '%s\n' 'The legacy Redis is stopped and lacks an AOF preparation receipt.' >&2
            exit 1
        fi

        # If copying fails, restart the old container with its original mount.
        trap 'if [[ "$resume_old" == true ]]; then docker start "$source" >/dev/null || true; fi; rm -f -- "$pending"' EXIT
        resume_old=true
        if [[ "$running" == true ]]; then
            docker stop --time -1 "$container" >/dev/null || exit 1
        fi
        [[ $(docker inspect --format '{{.State.Running}} {{.State.ExitCode}}' "$container") == 'false 0' ]] || exit 1
        if [[ ! -s "$archive" ]]; then
            docker cp "$container:/data/." - > "$pending" || exit 1
            tar -tf "$pending" | grep -E '(^|/)appendonly[^/]*\.manifest$' >/dev/null || exit 1
            mv -- "$pending" "$archive" || exit 1
        fi
        # Replaying an interrupted copy is allowed only for this source and a volume
        # with no consuming container. The private archive remains available for recovery.
        docker run --rm -i --network none --user 0 --entrypoint sh \
            --mount "type=volume,source=$FLOWDRAW_REDIS_VOLUME,target=/target" "$image" -ec '
                marker=/target/.flowdraw-redis-copy
                if [ -f "$marker" ]; then [ "$(cat "$marker")" = "$1" ]; else
                    [ -z "$(ls -A /target)" ]
                    printf "%s\n" "$1" > "$marker"
                fi
                tar -xpf - -C /target
                [ -s /target/appendonlydir/appendonly.aof.manifest ]
            ' sh "$source" < "$archive" || exit 1
        printf '%s\n' "$source" > "$ready.pending" || exit 1
        mv -- "$ready.pending" "$ready" || exit 1
        resume_old=false
    elif [[ -n "$container" && "$running" == true ]]; then
        # The named volume is already mounted, so no copy is needed. Generate an
        # AOF before restarting if this service was configured without one.
        selected=$(docker exec "$container" redis-cli --raw CONFIG GET appendonly) || exit 1
        if [[ "$selected" == $'appendonly\nno' ]]; then
            [[ $(docker exec "$container" redis-cli --raw CONFIG SET appendonly yes) == OK ]] || exit 1
        fi
        wait_for_redis_aof "$container" || exit 1
    fi

    "${redis_compose[@]}" up -d --no-deps --no-build --pull never --force-recreate redis || exit 1
    container=$("${base[@]}" ps -q redis) || exit 1
    [[ -n "$container" ]] && wait_for_redis_aof "$container" || exit 1
    printf 'FLOWDRAW_REDIS_MIGRATION=applied\n'
)

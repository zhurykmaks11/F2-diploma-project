#!/bin/bash
# Створення топіків доменних подій (Розділ 2.5.3, ADR-001). Ідемпотентно: --if-not-exists.
set -euo pipefail
BS=kafka:9092
KT=/opt/kafka/bin/kafka-topics.sh

create() { # name partitions [extra config...]
  local name=$1 parts=$2; shift 2
  "$KT" --bootstrap-server "$BS" --create --if-not-exists \
    --topic "$name" --partitions "$parts" --replication-factor 1 "$@"
}

# course.events — compacted: останній стан курсу для перебудови read-моделі (replay)
create course.events 3 --config cleanup.policy=compact --config min.compaction.lag.ms=60000
create order.events  3 --config retention.ms=604800000
create access.events 3 --config retention.ms=604800000

# Dead Letter Queues (алгоритм А2)
for t in course.events order.events access.events; do
  create "$t.dlq" 1 --config retention.ms=2592000000
done

"$KT" --bootstrap-server "$BS" --list

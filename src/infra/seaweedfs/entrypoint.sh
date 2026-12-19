#!/bin/sh
# Генерує конфігурацію S3-ідентичності з змінних середовища і запускає SeaweedFS
# (master + volume + filer + S3-шлюз в одному процесі). ADR-003.
set -eu
: "${S3_ACCESS_KEY:?}" "${S3_SECRET_KEY:?}"
cat > /tmp/s3.json <<JSON
{
  "identities": [
    {
      "name": "f2-services",
      "credentials": [{ "accessKey": "${S3_ACCESS_KEY}", "secretKey": "${S3_SECRET_KEY}" }],
      "actions": ["Admin", "Read", "Write", "List", "Tagging"]
    }
  ]
}
JSON
exec weed server -dir=/data -ip.bind=0.0.0.0 \
  -master.volumeSizeLimitMB=1024 -volume.max=0 \
  -s3 -s3.port=8333 -s3.config=/tmp/s3.json

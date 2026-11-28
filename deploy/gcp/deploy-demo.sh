#!/bin/bash
# Put the product on Google Cloud in demo mode: one small VM with https in front.
# Run it in Cloud Shell from the folder that holds this script, vm-startup.sh and the kit that
# deploy/gcp/make-kit.sh makes (halleydesk-app.tgz and, for the recorded voice, halleydesk-voice.tar.part-*):
#
#   bash deploy-demo.sh <project-id>
#
# Demo mode uses sample data and simulated calls: nobody is dialled and nothing is sent.
# Run it again with a newer kit to update the server: the address, the data key and the passwords stay.
# To remove everything: bash deploy-demo.sh <project-id> --delete
set -euo pipefail

PROJECT=${1:?give the project id, for example: bash deploy-demo.sh my-project}
ACTION=${2:-deploy}
REGION=${REGION:-asia-south1}
ZONE=${ZONE:-asia-south1-a}
MACHINE=${MACHINE:-e2-small}
NAME=halleydesk-demo
BUCKET="$PROJECT-$NAME"
HERE=$(cd "$(dirname "$0")" && pwd)
G="gcloud --project=$PROJECT --quiet"

if [ "$ACTION" = "--delete" ]; then
  $G compute instances delete $NAME --zone=$ZONE || true
  $G compute addresses delete $NAME-ip --region=$REGION || true
  $G compute firewall-rules delete $NAME-web || true
  $G storage rm -r "gs://$BUCKET" || true
  echo "Removed the demo VM, its address, the firewall rule and the bucket."
  exit 0
fi

[ -f "$HERE/halleydesk-app.tgz" ] || { echo "halleydesk-app.tgz is not beside this script"; exit 1; }
[ -f "$HERE/vm-startup.sh" ] || { echo "vm-startup.sh is not beside this script"; exit 1; }
cd "$HERE"
FILES=$(ls halleydesk-app.tgz halleydesk-voice.tar.part-* 2>/dev/null | sort)
VERSION=$(cat $FILES | sha256sum | cut -c1-12)
RUN=$(date +%s)
META="hd-bucket=$BUCKET,hd-objects=$(echo $FILES | tr ' ' '+'),hd-version=$VERSION,hd-run=$RUN"
echo "Kit: $(echo $FILES | wc -w) file(s), version $VERSION"

echo "== 1/6 Compute Engine API"
$G services enable compute.googleapis.com storage.googleapis.com

echo "== 2/6 bucket and application kit"
$G storage buckets describe "gs://$BUCKET" >/dev/null 2>&1 || \
  $G storage buckets create "gs://$BUCKET" --location=$REGION --uniform-bucket-level-access --public-access-prevention
$G storage cp $FILES "gs://$BUCKET/"
NUMBER=$($G projects describe "$PROJECT" --format='value(projectNumber)')
SA="$NUMBER-compute@developer.gserviceaccount.com"
$G storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$SA" --role=roles/storage.objectViewer >/dev/null

echo "== 3/6 network"
$G compute networks describe default >/dev/null 2>&1 || $G compute networks create default --subnet-mode=auto
$G compute firewall-rules describe $NAME-web >/dev/null 2>&1 || \
  $G compute firewall-rules create $NAME-web --network=default --allow=tcp:80,tcp:443 --target-tags=$NAME --source-ranges=0.0.0.0/0 \
    --description="Halley Desk demo: web traffic to the demo VM only"

echo "== 4/6 fixed address"
$G compute addresses describe $NAME-ip --region=$REGION >/dev/null 2>&1 || $G compute addresses create $NAME-ip --region=$REGION
IP=$($G compute addresses describe $NAME-ip --region=$REGION --format='value(address)')

echo "== 5/6 virtual machine ($MACHINE in $ZONE)"
if $G compute instances describe $NAME --zone=$ZONE >/dev/null 2>&1; then
  echo "The VM exists: giving it the new kit and restarting it."
  $G compute instances add-metadata $NAME --zone=$ZONE --metadata="$META" --metadata-from-file=startup-script="$HERE/vm-startup.sh"
  $G compute instances stop $NAME --zone=$ZONE
  $G compute instances start $NAME --zone=$ZONE
else
  $G compute instances create $NAME --zone=$ZONE --machine-type=$MACHINE \
    --image-family=debian-12 --image-project=debian-cloud --boot-disk-size=20GB \
    --address="$IP" --tags=$NAME --service-account="$SA" --scopes=storage-ro,logging-write \
    --shielded-secure-boot --shielded-vtpm --shielded-integrity-monitoring \
    --metadata="$META" --metadata-from-file=startup-script="$HERE/vm-startup.sh"
fi

echo "== 6/6 waiting for the server to come up (a first boot takes about 4 to 8 minutes, an update about 3)"
OUT=
for i in $(seq 1 90); do
  OUT=$($G compute instances get-serial-port-output $NAME --zone=$ZONE 2>/dev/null | grep 'HALLEYDESK' || true)
  if echo "$OUT" | grep -q "READY .* run=$RUN"; then break; fi
  if echo "$OUT" | tail -3 | grep -q 'SETUP FAILED'; then echo "$OUT" | tail -5; exit 1; fi
  printf '.'; sleep 10
done
echo
URL=$(echo "$OUT" | grep -o "READY [^ ]* run=$RUN" | tail -1 | cut -d' ' -f2 | tr -d '\r')
if [ -z "$URL" ]; then
  echo "The VM has not reported ready yet. Check again with:"
  echo "  gcloud --project=$PROJECT compute instances get-serial-port-output $NAME --zone=$ZONE | grep HALLEYDESK"
  exit 1
fi
LOGIN="$HOME/halleydesk-demo-login.txt"
DETAILS=$(echo "$OUT" | awk '/LOGIN-BEGIN/{buf=""} /HALLEYDESK-LOGIN:/{sub(/.*HALLEYDESK-LOGIN: /,""); buf=buf $0 "\n"} END{printf "%s", buf}' | tr -d '\r')
if [ -n "$DETAILS" ]; then ( umask 077; { echo "Address: $URL"; echo "$DETAILS"; } > "$LOGIN" ); fi
echo "============================================================"
echo " Demo is live:  $URL"
echo " Health check:  $URL/healthz"
echo " Sign-in details were saved to: $LOGIN"
echo "   show them with:  cat $LOGIN"
echo "============================================================"

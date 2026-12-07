#!/usr/bin/env bash
# Prueba el esquema en un PostgreSQL temporal (no necesita Supabase ni Internet).
# Requisitos: binarios de PostgreSQL 15+ (initdb, pg_ctl, psql, pgbench).
# Uso: bash supabase/tests/run_tests.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MIGRATION="$HERE/../migrations/20260101000000_init_schema.sql"
MIGRATION2="$HERE/../migrations/20260102000000_receipts.sql"
MIGRATION3="$HERE/../migrations/20260103000000_notable_roles.sql"
MIGRATION4="$HERE/../migrations/20260104000000_qr_seguridad_y_personal.sql"
MIGRATION5="$HERE/../migrations/20260105000000_sin_mozo_entrega_cocina.sql"
MIGRATION6="$HERE/../migrations/20260106000000_delivery.sql"
MIGRATION7="$HERE/../migrations/20260107000000_edit_delivery_fee.sql"
MIGRATION8="$HERE/../migrations/20260108000000_eliminar_mesas.sql"
MIGRATION9="$HERE/../migrations/20261207000000_delete_order.sql"
MIGRATION10="$HERE/../migrations/20261205000000_ticket_editing_and_payment_method.sql"
MIGRATION11="$HERE/../migrations/20261206000000_fix_ticket_editing_and_returns.sql"
MIGRATION12="$HERE/../migrations/20261207010000_delete_paid_group.sql"
MIGRATION13="$HERE/../migrations/20261208000000_clientes_delivery_total_fecha.sql"
MIGRATION14="$HERE/../migrations/20261209000000_reporte_por_categoria.sql"
PGBIN="${PGBIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}"
PORT="${PGPORT:-54999}"
DATA="$(mktemp -d)"
RUNAS=""
if [ "$(id -u)" = "0" ]; then            # PostgreSQL no arranca como root
  id postgres >/dev/null 2>&1 || useradd -m postgres
  chown -R postgres "$DATA"; chmod 700 "$DATA"
  RUNAS="su postgres -s /bin/bash -c"
fi
run() { if [ -n "$RUNAS" ]; then $RUNAS "$*"; else bash -c "$*"; fi; }
cleanup() { run "$PGBIN/pg_ctl -D $DATA stop -m immediate" >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT

run "$PGBIN/initdb -D $DATA -A trust -U postgres" >/dev/null
run "$PGBIN/pg_ctl -D $DATA -o '-p $PORT -k /tmp' -l $DATA/log -w start" >/dev/null
PSQL="$PGBIN/psql -h /tmp -p $PORT -U postgres -v ON_ERROR_STOP=1 -q"

echo "▶ Creando base de datos y simulando Supabase (roles, auth, storage, realtime)"
run "$PSQL -d postgres -c 'create database resto'" 
run "$PSQL -d resto -f $HERE/00_supabase_stubs.sql"
echo "▶ Aplicando la migración desde cero"
run "$PSQL -d resto -f $MIGRATION"
run "$PSQL -d resto -f $MIGRATION2"
run "$PSQL -d resto -f $MIGRATION3"
run "$PSQL -d resto -f $MIGRATION4"
run "$PSQL -d resto -f $MIGRATION5"
run "$PSQL -d resto -f $MIGRATION6"
echo "▶ Ejecutando pruebas funcionales y de seguridad"
run "$PSQL -d resto -f $HERE/01_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run.log"
if grep -q "FAIL\|ERROR" "$HERE/last_run.log"; then echo "✖ HAY FALLOS"; exit 1; fi
echo "▶ Pruebas de boletas (migración 2)"
run "$PSQL -d resto -f $HERE/03_receipts_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_receipts.log"
if grep -q "FAIL\|ERROR" "$HERE/last_run_receipts.log"; then echo "✖ HAY FALLOS EN BOLETAS"; exit 1; fi
echo "▶ Pruebas de pedidos sin mesa y puestos (migración 3)"
run "$PSQL -d resto -f $HERE/04_notable_roles_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_notable_roles.log"
if grep -q "FAIL\|ERROR" "$HERE/last_run_notable_roles.log"; then echo "✖ HAY FALLOS EN PEDIDOS SIN MESA / PUESTOS"; exit 1; fi
echo "▶ Pruebas de QR seguro (sesiones, confirmación) y baja de personal (migración 4)"
run "$PSQL -d resto -f $HERE/05_qr_security_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_qr_security.log"
if grep -q "FAIL\|ERROR" "$HERE/last_run_qr_security.log"; then echo "✖ HAY FALLOS EN QR SEGURO / BAJA DE PERSONAL"; exit 1; fi
echo "▶ Pruebas de puestos (sin Mozo, Cocina entrega) (migración 5)"
run "$PSQL -d resto -f $HERE/../../supabase/tests/06_sin_mozo_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_sin_mozo.log"
if grep -q "FAIL\|ERROR" "$HERE/last_run_sin_mozo.log"; then echo "✖ HAY FALLOS EN SIN MOZO / ENTREGA DESDE COCINA"; exit 1; fi
echo "▶ Pruebas de delivery (migración 6)"
run "$PSQL -d resto -f $HERE/07_delivery_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_delivery.log"
if grep -q "FAIL\|ERROR" "$HERE/last_run_delivery.log"; then echo "✖ HAY FALLOS EN DELIVERY"; exit 1; fi
echo "▶ Pruebas de eliminar mesas (migraciones 7 y 8)"
run "$PSQL -d resto -f $MIGRATION7"
run "$PSQL -d resto -f $MIGRATION8"
run "$PSQL -d resto -f $MIGRATION8"
run "$PSQL -d resto -f $HERE/08_delete_table_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_mesas.log"
if grep -q "FAIL\|ERROR:" "$HERE/last_run_mesas.log"; then echo "✖ HAY FALLOS EN MESAS"; exit 1; fi
echo "▶ Pruebas de eliminar pedidos (migración 20261207)"
run "$PSQL -d resto -f $MIGRATION9"
run "$PSQL -d resto -f $MIGRATION9"
run "$PSQL -d resto -f $HERE/09_delete_order_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_delete_order.log"
if grep -q "FAIL\|ERROR:" "$HERE/last_run_delete_order.log"; then echo "✖ HAY FALLOS EN ELIMINAR PEDIDOS"; exit 1; fi
echo "▶ Pruebas de eliminar cobradas (migraciones 20261205, 20261206 y 20261207010000)"
run "$PSQL -d resto -f $MIGRATION10"
run "$PSQL -d resto -f $MIGRATION11"
run "$PSQL -d resto -f $MIGRATION12"
run "$PSQL -d resto -f $MIGRATION12"
run "$PSQL -d resto -f $HERE/10_delete_paid_group_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_delete_paid_group.log"
if grep -q "FAIL\|ERROR:" "$HERE/last_run_delete_paid_group.log"; then echo "✖ HAY FALLOS EN ELIMINAR COBRADAS"; exit 1; fi
echo "▶ Pruebas de clientes de delivery, total editable y fecha de cobradas (migración 20261208)"
run "$PSQL -d resto -f $MIGRATION13"
run "$PSQL -d resto -f $MIGRATION13"
run "$PSQL -d resto -f $HERE/11_clientes_total_fecha_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_clientes_total_fecha.log"
if grep -q "FAIL\|ERROR:" "$HERE/last_run_clientes_total_fecha.log"; then echo "✖ HAY FALLOS EN CLIENTES / TOTAL / FECHA"; exit 1; fi
echo "▶ Pruebas del reporte por categoría (migración 20261209)"
run "$PSQL -d resto -f $MIGRATION14"
run "$PSQL -d resto -f $MIGRATION14"
run "$PSQL -d resto -f $HERE/12_reporte_categoria_tests.sql" 2>&1 | sed -e 's/^psql:.*NOTICE:  //' -e 's/^NOTICE:  //' | grep -E "PASS|FAIL|===|ERROR" | tee "$HERE/last_run_reporte_categoria.log"
if grep -q "FAIL\|ERROR:" "$HERE/last_run_reporte_categoria.log"; then echo "✖ HAY FALLOS EN EL REPORTE POR CATEGORÍA"; exit 1; fi
echo "▶ Prueba de concurrencia (pgbench): 8 clientes, misma clave y claves distintas"
run "$PSQL -d resto -f $HERE/02_concurrency_setup.sql"
OUT=$(run "$PGBIN/pgbench -h /tmp -p $PORT -U postgres -n -c 8 -j 4 -t 25 -f $HERE/02_race_same_request.sql resto" 2>&1)
echo "$OUT" | grep -E "number of (transactions|failed)|processed"
OUT2=$(run "$PGBIN/pgbench -h /tmp -p $PORT -U postgres -n -c 8 -j 4 -t 25 -f $HERE/02_race_distinct.sql resto" 2>&1)
echo "$OUT2" | grep -E "number of (transactions|failed)|processed"
run "$PSQL -d resto -f $HERE/02_concurrency_check.sql" 2>&1 | grep -E "PASS|FAIL|ERROR"
echo "✔ TODO OK"

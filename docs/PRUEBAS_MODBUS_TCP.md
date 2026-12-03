# Pruebas de Modbus TCP

JW Modbus Tool habla Modbus TCP como **master (cliente)** desde la 0.2.0:
en **Dispositivos → Conectar → TCP / Ethernet** se escribe la IP, el puerto
(502 por defecto), el protocolo (**Modbus TCP (MBAP)** o **RTU sobre TCP**
para pasarelas serie-Ethernet), el timeout y se pulsa **Conectar**. Desde ahí
funcionan igual que por serie: Escanear, Lecturas (ventanas de sondeo),
Funciones, Pruebas y Tráfico.

El **Simulador** también publica sus slaves virtuales como servidor Modbus
TCP (ver `GUIA_USO_SIMULADOR.md`).

## 1. Contra un servidor ajeno (sin hardware)

Comprueba que el master habla Modbus TCP estándar con un servidor que no es
nuestro (pymodbus):

```bash
pip install pymodbus
npm run build:main
python scripts/tcp/pymodbus-server.py --port 5502            # terminal 1
node scripts/tcp/tcp-interop.mjs --port 5502 --rounds 200    # terminal 2
```

Prueba FC1, FC2, FC3, FC4, FC5, FC6, FC15, FC16, FC22, FC23, FC43/14 y la
excepción 02, y luego 200 lecturas seguidas. Para RTU sobre TCP:

```bash
python scripts/tcp/pymodbus-server.py --port 5503 --framing rtu
node scripts/tcp/tcp-interop.mjs --port 5503 --framing rtu
```

Solo existe el unit id 1; los demás no responden, como el JWPLC. Con
`--pasarela` contestan la excepción 0B, como una pasarela TCP/RS-485 sin
equipo detrás: el escaneo de la app debe mostrar igual solo el ID 1.

Resultado 03/12/2026 (pymodbus 3.16.2): MBAP 215/215 pasos OK, RTU sobre TCP
65/65 pasos OK. App empaquetada (Linux, pestaña TCP / Ethernet): escaneo
encuentra solo el ID 1 en modo directo y en modo pasarela, y la lectura
rápida FC3 devuelve los valores del servidor.

En Windows el mismo servidor sirve para probar la app empaquetada: con el
servidor corriendo, conectar en **TCP / Ethernet** a `127.0.0.1`, puerto
`5502`, y leer FC3 desde 0 (debe dar 100, 101, 102…).

## 2. Contra el JWPLC Basic por Ethernet

El JWPLC hace de servidor con la librería `JWPLC_ModbusTCP` (Ethernet W5500;
por WiFi todavía no hay servidor Modbus TCP en el package).

1. Cargar el ejemplo **JWPLC_ModbusTCP → 01.ModbusTCP_Server** (unit ID 1,
   puerto 502, 16 holding, 16 input, 8 coils, 8 discretas).
2. Abrir el monitor serie y anotar la IP que imprime `Modbus TCP READY`.
3. En la app: **TCP / Ethernet**, esa IP, puerto 502, Modbus TCP (MBAP),
   **Conectar** y **Escanear** (debe aparecer el ID 1).
4. En **Lecturas**: FC3 desde 0, 16 registros; escribir un valor con doble
   clic y verlo en el monitor serie (`Holding[0]`). FC4 dirección 0 cuenta
   segundos.

Sin la interfaz, desde la PC con el repo:

```bash
node scripts/tcp/tcp-interop.mjs --host <IP del JWPLC> --port 502 --equipo
```

(`--equipo` solo lee FC3 y escribe/relee FC6 en la dirección `--dir`, 0 por
defecto, para no depender del mapa del servidor de referencia).

## Modbus UDP y Modbus/TCP Security (TLS) — desde 0.3

El servidor de referencia también atiende UDP y TLS:

```
python scripts/tcp/pymodbus-server.py --udp --port 5503
python scripts/tcp/pymodbus-server.py --tls --port 8802
npm run build:main
node scripts/tcp/tcp-interop.mjs --red udp --port 5503
node scripts/tcp/tcp-interop.mjs --red tls --port 8802
```

El modo TLS usa los certificados de prueba de `tests/fixtures/tls` (CA propia,
servidor `localhost`/`127.0.0.1` y cliente con rol «Operator»). El servidor
exige certificado de cliente, como pide la especificación Modbus/TCP Security.
Para otros certificados: `--cert cliente.pem --key cliente.key --ca ca.pem`;
`--sin-verificar` acepta un servidor con certificado propio no verificado.

En la app: Dispositivos → TCP / Ethernet → **Red**: TCP, UDP o TLS. Con TLS
el puerto cambia a 802 y aparecen los campos del certificado, la clave y la
CA. El Simulador atiende UDP en el mismo puerto que TCP si se marca «Atender
también Modbus UDP en el mismo puerto».

Resultado 03/12: 35/35 pasos por UDP y 35/35 por TLS contra pymodbus 3.16.

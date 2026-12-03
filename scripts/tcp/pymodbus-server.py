#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Servidor Modbus TCP de referencia (pymodbus, ajeno a JW Modbus Tool) para
# comprobar que el master de la app habla Modbus TCP estándar.
#
#   pip install pymodbus
#   python scripts/tcp/pymodbus-server.py [--port 5502] [--framing socket|rtu] [--pasarela]
#   python scripts/tcp/pymodbus-server.py --udp            (Modbus UDP)
#   python scripts/tcp/pymodbus-server.py --tls --port 8802 (Modbus/TCP Security,
#       con los certificados de prueba de tests/fixtures/tls; exige certificado de cliente)
#
# Solo existe el unit id 1. Por defecto los demás no responden (como el JWPLC
# con JWPLC_ModbusTCP); con --pasarela responden la excepción 0B, como una
# pasarela TCP/RS-485 sin equipo detrás de ese id.
#
# Memoria del unit id 1:
#   coils 0..15 = 1,0,1,0...   discretas 0..15 = 0,1,0,1...
#   holding 0..15 = 100..115   input 0..15 = 200..215
# Identificación (FC43/14): VendorName «JW Control», ProductCode «REF-TCP».
import argparse
import asyncio

from pymodbus import FramerType
from pymodbus.datastore import (ModbusDeviceContext, ModbusSequentialDataBlock,
                                ModbusServerContext)
from pymodbus.pdu import ExceptionResponse
from pymodbus.pdu.device import ModbusDeviceIdentification
import os
import ssl

from pymodbus.server import StartAsyncTcpServer, StartAsyncTlsServer, StartAsyncUdpServer


def block(values):
    # En pymodbus 3.x el bloque empieza en 1 y la dirección 0 del PDU cae en el primer dato.
    return ModbusSequentialDataBlock(1, [int(v) for v in values] + [0] * 64)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5502)
    parser.add_argument("--framing", choices=["socket", "rtu"], default="socket")
    parser.add_argument("--pasarela", action="store_true")
    parser.add_argument("--udp", action="store_true", help="Modbus UDP en vez de TCP")
    parser.add_argument("--tls", action="store_true", help="Modbus/TCP Security (TLS con certificado de cliente)")
    args = parser.parse_args()

    device = ModbusDeviceContext(
        co=block([i % 2 == 0 for i in range(16)]),
        di=block([i % 2 == 1 for i in range(16)]),
        hr=block([100 + i for i in range(16)]),
        ir=block([200 + i for i in range(16)]),
    )
    context = ModbusServerContext(devices={1: device}, single=False)
    identity = ModbusDeviceIdentification(info_name={
        "VendorName": "JW Control",
        "ProductCode": "REF-TCP",
        "MajorMinorRevision": "1.0",
    })
    framer = FramerType.SOCKET if args.framing == "socket" else FramerType.RTU
    net = "UDP" if args.udp else "TLS" if args.tls else "TCP"
    print(f"Servidor Modbus {net} ({args.framing}) en {args.host}:{args.port}", flush=True)
    def as_gateway(sending, pdu):
        # pymodbus contesta 04 por un unit id que no tiene; una pasarela contesta 0B.
        if sending and args.pasarela and pdu.dev_id != 1 and isinstance(pdu, ExceptionResponse):
            pdu.exception_code = 0x0B
        return pdu

    def silent_for_others(sending, data):
        # Sin --pasarela, un unit id que no existe no recibe respuesta (timeout).
        if sending and not args.pasarela and data:
            unit = data[6] if args.framing == "socket" and len(data) > 6 else data[0]
            if unit != 1:
                return b""
        return data

    common = dict(
        context=context,
        identity=identity,
        address=(args.host, args.port),
        framer=framer,
        trace_pdu=as_gateway,
        trace_packet=silent_for_others,
    )
    if args.udp:
        await StartAsyncUdpServer(**common)
    elif args.tls:
        certs = os.path.join(os.path.dirname(__file__), "..", "..", "tests", "fixtures", "tls")
        sslctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH, cafile=os.path.join(certs, "ca.pem"))
        sslctx.load_cert_chain(os.path.join(certs, "server.pem"), os.path.join(certs, "server.key"))
        sslctx.verify_mode = ssl.CERT_REQUIRED
        if args.framing == "socket":
            common["framer"] = FramerType.TLS
        await StartAsyncTlsServer(sslctx=sslctx, **common)
    else:
        await StartAsyncTcpServer(**common)


if __name__ == "__main__":
    asyncio.run(main())

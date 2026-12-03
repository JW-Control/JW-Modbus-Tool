#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Servidor Modbus TCP de referencia (pymodbus, ajeno a JW Modbus Tool) para
# comprobar que el master de la app habla Modbus TCP estándar.
#
#   pip install pymodbus
#   python scripts/tcp/pymodbus-server.py [--port 5502] [--framing socket|rtu]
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
from pymodbus.pdu.device import ModbusDeviceIdentification
from pymodbus.server import StartAsyncTcpServer


def block(values):
    # En pymodbus 3.x el bloque empieza en 1 y la dirección 0 del PDU cae en el primer dato.
    return ModbusSequentialDataBlock(1, [int(v) for v in values] + [0] * 64)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5502)
    parser.add_argument("--framing", choices=["socket", "rtu"], default="socket")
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
    print(f"Servidor Modbus TCP ({args.framing}) en {args.host}:{args.port}", flush=True)
    await StartAsyncTcpServer(context=context, identity=identity, address=(args.host, args.port), framer=framer)


if __name__ == "__main__":
    asyncio.run(main())

export enum FunctionCode {
  ReadCoils = 0x01,
  ReadDiscreteInputs = 0x02,
  ReadHoldingRegisters = 0x03,
  ReadInputRegisters = 0x04,
  WriteSingleCoil = 0x05,
  WriteSingleRegister = 0x06,
  WriteMultipleCoils = 0x0f,
  ReadExceptionStatus = 0x07,
  Diagnostics = 0x08,
  GetCommEventCounter = 0x0b,
  GetCommEventLog = 0x0c,
  WriteMultipleRegisters = 0x10,
  ReportServerId = 0x11,
  ReadFileRecord = 0x14,
  WriteFileRecord = 0x15,
  MaskWriteRegister = 0x16,
  ReadWriteMultipleRegisters = 0x17,
  ReadFifoQueue = 0x18,
  EncapsulatedInterface = 0x2b
}

/** FC08 sub-functions (Modbus Application Protocol 1.1b3, 6.8). */
export const diagnosticSubFunctions: Array<{ code: number; name: string; serialOnly?: boolean }> = [
  { code: 0x00, name: "Return Query Data (eco)" },
  { code: 0x01, name: "Restart Communications Option" },
  { code: 0x02, name: "Return Diagnostic Register" },
  { code: 0x03, name: "Change ASCII Input Delimiter" },
  { code: 0x04, name: "Force Listen Only Mode" },
  { code: 0x0a, name: "Clear Counters and Diagnostic Register" },
  { code: 0x0b, name: "Return Bus Message Count" },
  { code: 0x0c, name: "Return Bus Communication Error Count" },
  { code: 0x0d, name: "Return Bus Exception Error Count" },
  { code: 0x0e, name: "Return Server Message Count" },
  { code: 0x0f, name: "Return Server No Response Count" },
  { code: 0x10, name: "Return Server NAK Count" },
  { code: 0x11, name: "Return Server Busy Count" },
  { code: 0x12, name: "Return Bus Character Overrun Count" },
  { code: 0x14, name: "Clear Overrun Counter and Flag" }
];

export function diagnosticSubFunctionName(code: number): string {
  return diagnosticSubFunctions.find((item) => item.code === code)?.name ?? `Subfunción 0x${code.toString(16).padStart(4, "0")}`;
}

/** MEI type of FC43 used for Read Device Identification. */
export const MEI_READ_DEVICE_ID = 0x0e;

export const supportedFunctionCodes = new Set<number>([
  FunctionCode.ReadCoils,
  FunctionCode.ReadDiscreteInputs,
  FunctionCode.ReadHoldingRegisters,
  FunctionCode.ReadInputRegisters,
  FunctionCode.WriteSingleCoil,
  FunctionCode.WriteSingleRegister,
  FunctionCode.WriteMultipleCoils,
  FunctionCode.WriteMultipleRegisters,
  FunctionCode.ReportServerId,
  FunctionCode.MaskWriteRegister,
  FunctionCode.ReadWriteMultipleRegisters,
  FunctionCode.EncapsulatedInterface,
  FunctionCode.ReadExceptionStatus,
  FunctionCode.Diagnostics,
  FunctionCode.GetCommEventCounter,
  FunctionCode.GetCommEventLog,
  FunctionCode.ReadFileRecord,
  FunctionCode.WriteFileRecord,
  FunctionCode.ReadFifoQueue
]);

export function functionCodeName(functionCode: number): string {
  switch (functionCode) {
    case FunctionCode.ReadCoils:
      return "Read Coils";
    case FunctionCode.ReadDiscreteInputs:
      return "Read Discrete Inputs";
    case FunctionCode.ReadHoldingRegisters:
      return "Read Holding Registers";
    case FunctionCode.ReadInputRegisters:
      return "Read Input Registers";
    case FunctionCode.WriteSingleCoil:
      return "Write Single Coil";
    case FunctionCode.WriteSingleRegister:
      return "Write Single Register";
    case FunctionCode.WriteMultipleCoils:
      return "Write Multiple Coils";
    case FunctionCode.WriteMultipleRegisters:
      return "Write Multiple Registers";
    case FunctionCode.ReportServerId:
      return "Report Server ID";
    case FunctionCode.MaskWriteRegister:
      return "Mask Write Register";
    case FunctionCode.ReadWriteMultipleRegisters:
      return "Read/Write Multiple Registers";
    case FunctionCode.EncapsulatedInterface:
      return "Read Device Identification";
    case FunctionCode.ReadExceptionStatus:
      return "Read Exception Status";
    case FunctionCode.Diagnostics:
      return "Diagnostics";
    case FunctionCode.GetCommEventCounter:
      return "Get Comm Event Counter";
    case FunctionCode.GetCommEventLog:
      return "Get Comm Event Log";
    case FunctionCode.ReadFileRecord:
      return "Read File Record";
    case FunctionCode.WriteFileRecord:
      return "Write File Record";
    case FunctionCode.ReadFifoQueue:
      return "Read FIFO Queue";
    default:
      return `Unknown Function 0x${functionCode.toString(16).padStart(2, "0")}`;
  }
}

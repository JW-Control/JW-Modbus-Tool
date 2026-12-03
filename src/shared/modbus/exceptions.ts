export enum ExceptionCode {
  IllegalFunction = 0x01,
  IllegalDataAddress = 0x02,
  IllegalDataValue = 0x03,
  SlaveDeviceFailure = 0x04
}

export interface DecodedExceptionResponse {
  unitId: number;
  functionCode: number;
  exceptionFunctionCode: number;
  exceptionCode: ExceptionCode;
  exceptionName: string;
}

/** Exception 0A: the gateway has no path to the requested unit id. */
export const GATEWAY_PATH_UNAVAILABLE = 0x0a;
/** Exception 0B: the gateway forwarded the request but the device behind it did not answer. */
export const GATEWAY_TARGET_NO_RESPONSE = 0x0b;

/**
 * True for the exceptions a Modbus TCP gateway sends for unit ids it has no
 * device behind: the gateway answered, but there is no device at that id.
 */
export function isGatewayMiss(exceptionCode: number | undefined): boolean {
  return exceptionCode === GATEWAY_PATH_UNAVAILABLE || exceptionCode === GATEWAY_TARGET_NO_RESPONSE;
}

export function toExceptionFunctionCode(functionCode: number): number {
  return functionCode | 0x80;
}

export function isExceptionFunctionCode(functionCode: number): boolean {
  return (functionCode & 0x80) === 0x80;
}

export function originalFunctionCode(exceptionFunctionCode: number): number {
  return exceptionFunctionCode & 0x7f;
}

export function exceptionCodeName(exceptionCode: number): string {
  switch (exceptionCode) {
    case ExceptionCode.IllegalFunction:
      return "Illegal Function";
    case ExceptionCode.IllegalDataAddress:
      return "Illegal Data Address";
    case ExceptionCode.IllegalDataValue:
      return "Illegal Data Value";
    case ExceptionCode.SlaveDeviceFailure:
      return "Slave Device Failure";
    case GATEWAY_PATH_UNAVAILABLE:
      return "Gateway Path Unavailable";
    case GATEWAY_TARGET_NO_RESPONSE:
      return "Gateway Target Device Failed to Respond";
    default:
      return `Unknown Exception 0x${exceptionCode.toString(16).padStart(2, "0")}`;
  }
}

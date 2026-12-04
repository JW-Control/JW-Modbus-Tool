export {};

import type {
  ModbusCommand,
  RawFrameCommand,
  ReadCoilsCommand,
  ReadDiscreteInputsCommand,
  ReadHoldingRegistersCommand,
  ReadInputRegistersCommand,
  RtuMasterActionResult,
  ValidationSequenceCommand,
  ValidationSequenceResult,
  WriteMultipleCoilsCommand,
  WriteMultipleRegistersCommand,
  WriteSingleCoilCommand,
  WriteSingleRegisterCommand
} from "../shared/modbus/masterActionTypes.js";
import type {
  CopyMarkdownReportResult,
  SaveMarkdownReportRequest,
  SaveMarkdownReportResult
} from "../shared/report/types.js";
import type {
  SerialConnectionState,
  SerialOperationResult,
  SerialPortConfig,
  SerialPortDescriptor
} from "../shared/serial/types.js";
import type {
  AddVirtualDeviceRequest,
  SetVirtualFaultsRequest,
  SetVirtualGeneratorsRequest,
  SetVirtualValueRequest,
  SlaveSimulatorEvent,
  SlaveSimulatorState,
  SlaveTcpConfig,
  SlaveTrafficEntry,
  VirtualDeviceConfig,
  VirtualDeviceSnapshot
} from "../shared/slave/types.js";
import type { AppendTextFileRequest, SaveTextFileRequest, SaveTextFileResult } from "../shared/files/types.js";
import type {
  OpenSessionFileRequest,
  OpenSessionFileResult,
  SaveSessionFileRequest,
  SaveSessionFileResult
} from "../shared/session/types.js";

declare global {
  /** Version from package.json, injected by Vite. */
  const __APP_VERSION__: string;

  interface Window {
    jwModbus?: {
      appName: string;
      versions: {
        chrome?: string;
        electron?: string;
        node?: string;
      };
      window?: {
        minimize: () => void;
        maximize: () => void;
        close: () => void;
      };
      serial: {
        listPorts: () => Promise<SerialOperationResult<SerialPortDescriptor[]>>;
        getConnectionState: () => Promise<SerialOperationResult<SerialConnectionState>>;
        open: (config: SerialPortConfig) => Promise<SerialOperationResult<SerialConnectionState>>;
        close: () => Promise<SerialOperationResult<SerialConnectionState>>;
      };
      excel?: {
        /** Writes rows into a sheet of the open Excel workbook (Windows). */
        write: (request: { sheet: string; rows: Array<Array<string | number | boolean | null>> }) => Promise<SerialOperationResult<{ ok: boolean }>>;
        stop: () => Promise<SerialOperationResult<{ ok: boolean }>>;
      };
      connections?: {
        /** Opens the own connection of a poll window (`id` = window id). */
        open: (request: { id: string; config: SerialPortConfig }) => Promise<SerialOperationResult<SerialConnectionState>>;
        close: (id: string) => Promise<SerialOperationResult<{ connected: boolean }>>;
        list: () => Promise<SerialOperationResult<Array<{ id: string; state: SerialConnectionState }>>>;
      };
      modbus: {
        readCoils: (
          command: ReadCoilsCommand
        ) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        readDiscreteInputs: (
          command: ReadDiscreteInputsCommand
        ) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        readHoldingRegisters: (
          command: ReadHoldingRegistersCommand
        ) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        readInputRegisters: (
          command: ReadInputRegistersCommand
        ) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        writeSingleCoil: (
          command: WriteSingleCoilCommand
        ) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        writeMultipleCoils: (
          command: WriteMultipleCoilsCommand
        ) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        writeSingleRegister: (
          command: WriteSingleRegisterCommand
        ) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        writeMultipleRegisters: (
          command: WriteMultipleRegistersCommand
        ) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        execute: (command: ModbusCommand) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        sendRaw: (command: RawFrameCommand) => Promise<SerialOperationResult<RtuMasterActionResult>>;
        runJwplcValidation: (
          command: ValidationSequenceCommand
        ) => Promise<SerialOperationResult<ValidationSequenceResult>>;
      };
      slave: {
        getState: () => Promise<SerialOperationResult<SlaveSimulatorState>>;
        start: (config: SerialPortConfig) => Promise<SerialOperationResult<SlaveSimulatorState>>;
        stop: () => Promise<SerialOperationResult<SlaveSimulatorState>>;
        startTcp: (config: SlaveTcpConfig) => Promise<SerialOperationResult<SlaveSimulatorState>>;
        stopTcp: () => Promise<SerialOperationResult<SlaveSimulatorState>>;
        addDevice: (request: AddVirtualDeviceRequest) => Promise<SerialOperationResult<SlaveSimulatorState>>;
        removeDevice: (unitId: number) => Promise<SerialOperationResult<SlaveSimulatorState>>;
        getDevice: (unitId: number) => Promise<SerialOperationResult<VirtualDeviceSnapshot>>;
        setValue: (request: SetVirtualValueRequest) => Promise<SerialOperationResult<VirtualDeviceSnapshot>>;
        setFaults: (request: SetVirtualFaultsRequest) => Promise<SerialOperationResult<SlaveSimulatorState>>;
        setGenerators: (request: SetVirtualGeneratorsRequest) => Promise<SerialOperationResult<SlaveSimulatorState>>;
        exportDevices: () => Promise<SerialOperationResult<VirtualDeviceConfig[]>>;
        getTraffic: () => Promise<SerialOperationResult<SlaveTrafficEntry[]>>;
        clearTraffic: () => Promise<SerialOperationResult<void>>;
        importDevices: (devices: VirtualDeviceConfig[]) => Promise<SerialOperationResult<SlaveSimulatorState>>;
        onEvent: (listener: (event: SlaveSimulatorEvent) => void) => () => void;
      };
      files: {
        /** Asks where to save (unless `filePath` is given) and writes the text. */
        saveText: (request: SaveTextFileRequest) => Promise<SerialOperationResult<SaveTextFileResult>>;
        /** Appends to a file chosen earlier with `saveText`. */
        appendText: (request: AppendTextFileRequest) => Promise<SerialOperationResult<{ bytesWritten: number }>>;
        /** Shows an open dialog and returns the chosen path (null when canceled). */
        pickFile?: (request: { title?: string; filters?: Array<{ name: string; extensions: string[] }> }) => Promise<SerialOperationResult<{ filePath: string | null }>>;
      };
      sessions: {
        saveFile: (
          request: SaveSessionFileRequest
        ) => Promise<SerialOperationResult<SaveSessionFileResult>>;
        openFile: (
          request?: OpenSessionFileRequest
        ) => Promise<SerialOperationResult<OpenSessionFileResult>>;
      };
      reports: {
        copyMarkdown: (markdown: string) => Promise<SerialOperationResult<CopyMarkdownReportResult>>;
        saveMarkdown: (
          request: SaveMarkdownReportRequest
        ) => Promise<SerialOperationResult<SaveMarkdownReportResult>>;
      };
    };
  }
}

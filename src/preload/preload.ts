import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("jwModbus", {
  appName: "JW Modbus Tool",
  versions: {
    chrome: process.versions.chrome,
    electron: process.versions.electron,
    node: process.versions.node
  },
  window: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    maximize: () => ipcRenderer.invoke("window:maximize"),
    close: () => ipcRenderer.invoke("window:close")
  },
  serial: {
    listPorts: () => ipcRenderer.invoke("serial:listPorts"),
    getConnectionState: () => ipcRenderer.invoke("serial:getConnectionState"),
    open: (config: unknown) => ipcRenderer.invoke("serial:open", config),
    close: () => ipcRenderer.invoke("serial:close")
  },
  excel: {
    write: (request: unknown) => ipcRenderer.invoke("excel:write", request),
    stop: () => ipcRenderer.invoke("excel:stop")
  },
  connections: {
    open: (request: unknown) => ipcRenderer.invoke("connections:open", request),
    close: (id: unknown) => ipcRenderer.invoke("connections:close", id),
    list: () => ipcRenderer.invoke("connections:list")
  },
  modbus: {
    readCoils: (command: unknown) => ipcRenderer.invoke("modbus:readCoils", command),
    readDiscreteInputs: (command: unknown) => ipcRenderer.invoke("modbus:readDiscreteInputs", command),
    readHoldingRegisters: (command: unknown) => ipcRenderer.invoke("modbus:readHoldingRegisters", command),
    readInputRegisters: (command: unknown) => ipcRenderer.invoke("modbus:readInputRegisters", command),
    writeSingleCoil: (command: unknown) => ipcRenderer.invoke("modbus:writeSingleCoil", command),
    writeMultipleCoils: (command: unknown) => ipcRenderer.invoke("modbus:writeMultipleCoils", command),
    writeSingleRegister: (command: unknown) => ipcRenderer.invoke("modbus:writeSingleRegister", command),
    writeMultipleRegisters: (command: unknown) => ipcRenderer.invoke("modbus:writeMultipleRegisters", command),
    execute: (command: unknown) => ipcRenderer.invoke("modbus:execute", command),
    sendRaw: (command: unknown) => ipcRenderer.invoke("modbus:sendRaw", command),
    runJwplcValidation: (command: unknown) => ipcRenderer.invoke("modbus:runJwplcValidation", command)
  },
  slave: {
    getState: () => ipcRenderer.invoke("slave:getState"),
    start: (config: unknown) => ipcRenderer.invoke("slave:start", config),
    stop: () => ipcRenderer.invoke("slave:stop"),
    startTcp: (config: unknown) => ipcRenderer.invoke("slave:startTcp", config),
    stopTcp: () => ipcRenderer.invoke("slave:stopTcp"),
    addDevice: (request: unknown) => ipcRenderer.invoke("slave:addDevice", request),
    removeDevice: (unitId: unknown) => ipcRenderer.invoke("slave:removeDevice", unitId),
    getDevice: (unitId: unknown) => ipcRenderer.invoke("slave:getDevice", unitId),
    setValue: (request: unknown) => ipcRenderer.invoke("slave:setValue", request),
    setFaults: (request: unknown) => ipcRenderer.invoke("slave:setFaults", request),
    setGenerators: (request: unknown) => ipcRenderer.invoke("slave:setGenerators", request),
    exportDevices: () => ipcRenderer.invoke("slave:exportDevices"),
    getTraffic: () => ipcRenderer.invoke("slave:getTraffic"),
    clearTraffic: () => ipcRenderer.invoke("slave:clearTraffic"),
    importDevices: (devices: unknown) => ipcRenderer.invoke("slave:importDevices", devices),
    onEvent: (listener: (event: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => listener(payload);
      ipcRenderer.on("slave:event", handler);
      return () => {
        ipcRenderer.removeListener("slave:event", handler);
      };
    }
  },
  files: {
    saveText: (request: unknown) => ipcRenderer.invoke("file:saveText", request),
    pickFile: (request: unknown) => ipcRenderer.invoke("file:pickFile", request),
    appendText: (request: unknown) => ipcRenderer.invoke("file:appendText", request)
  },
  sessions: {
    saveFile: (request: unknown) => ipcRenderer.invoke("session:saveFile", request),
    openFile: (request?: unknown) => ipcRenderer.invoke("session:openFile", request)
  },
  reports: {
    copyMarkdown: (markdown: unknown) => ipcRenderer.invoke("report:copyMarkdown", markdown),
    saveMarkdown: (request: unknown) => ipcRenderer.invoke("report:saveMarkdown", request)
  }
});

// Decodificador de tramas: pega una trama (RTU, ASCII o TCP) y la desarma.
// Se usa como tarjeta en Funciones y dentro del detalle de Tráfico.
import { useMemo, useState } from "react";
import { CheckCircle2, ScanSearch, XCircle } from "lucide-react";
import { framingLabels } from "../shared/modbus/adu.js";
import { decodeFrame, type DecodedFrame, type DirectionHint, type FramingHint } from "../shared/modbus/frameDecoder.js";

const DIRECTION_LABELS: Record<DecodedFrame["direction"], string> = {
  request: "Solicitud (maestro → esclavo)",
  response: "Respuesta (esclavo → maestro)",
  echo: "Solicitud o respuesta (la respuesta repite la solicitud)"
};

export const FRAME_DECODER_EXAMPLE = "01 03 00 00 00 0A C5 CD";

export function FrameDecoderPanel({ initialText = FRAME_DECODER_EXAMPLE, initialDirection = "auto", showInput = true }: { initialText?: string; initialDirection?: DirectionHint; showInput?: boolean }) {
  const [text, setText] = useState(initialText);
  const [framing, setFraming] = useState<FramingHint>("auto");
  const [direction, setDirection] = useState<DirectionHint>(initialDirection);

  const outcome = useMemo(() => {
    try {
      return { frame: decodeFrame(text, framing, direction) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }, [text, framing, direction]);

  return (
    <div className="frameDecoder">
      {showInput ? (
        <textarea value={text} spellCheck={false} placeholder="Pega aquí la trama: 01 03 00 00 00 0A C5 CD, :01030000000AF2 o la trama TCP" onChange={(event) => setText(event.target.value)} />
      ) : (
        <code className="fdRaw">{text}</code>
      )}
      <div className="fnRow">
        <label className="pf">
          <span>Transporte</span>
          <select value={framing} onChange={(event) => setFraming(event.target.value as FramingHint)}>
            <option value="auto">Detectar solo</option>
            <option value="rtu">RTU</option>
            <option value="ascii">ASCII</option>
            <option value="tcp">TCP (MBAP)</option>
          </select>
        </label>
        <label className="pf">
          <span>Sentido</span>
          <select value={direction} onChange={(event) => setDirection(event.target.value as DirectionHint)}>
            <option value="auto">Detectar solo</option>
            <option value="request">Solicitud</option>
            <option value="response">Respuesta</option>
          </select>
        </label>
      </div>
      {"error" in outcome ? (
        <div className="fnResult bad">{outcome.error}</div>
      ) : (
        <DecodedView frame={outcome.frame} />
      )}
    </div>
  );
}

function DecodedView({ frame }: { frame: DecodedFrame }) {
  const good = frame.checkOk && frame.lengthOk;
  return (
    <div className={`fnResult ${good ? "" : "bad"}`}>
      <div className="fdBadges">
        <span className="fdBadge">{framingLabels[frame.framing]}{frame.detected ? " (detectado)" : ""}</span>
        <span className="fdBadge">{DIRECTION_LABELS[frame.direction]}</span>
        <span className={`fdBadge ${frame.checkOk ? "ok" : "bad"}`}>
          {frame.checkOk ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
          {frame.checkDetail}
        </span>
        <span className="fdBadge">{frame.bytes.length} bytes</span>
      </div>
      <dl>
        {frame.fields.map((field, index) => (
          <FieldRow key={`${field.label}-${index}`} label={field.label} value={field.value} />
        ))}
      </dl>
      {frame.notes.length ? <ul className="fdNotes">{frame.notes.map((note) => <li key={note}>{note}</li>)}</ul> : null}
    </div>
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return <><dt>{label}</dt><dd>{value}</dd></>;
}

export { ScanSearch as FrameDecoderIcon };

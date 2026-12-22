// client/src/components/creatives/FieldSelect.tsx
import { selectCls } from "@/components/PerformanceUi";
import { FIELDS, GROUP_LABEL, type FieldGroup } from "@shared/performance/adRecord";
import type { MixDim } from "@shared/performance/creativeTags";

/** Every field, grouped as in the ad record; product line first when asked for. */
export function FieldSelect({ value, onChange, withProduct, label, none }: { value: MixDim | ""; onChange: (v: MixDim) => void; withProduct?: boolean; label: string; /** text of an empty first option */ none?: string }) {
  return (
    <select className={selectCls} value={value} onChange={(e) => onChange(e.target.value as MixDim)} aria-label={label}>
      {none && <option value="">{none}</option>}
      {withProduct && <option value="product">Product line</option>}
      {(Object.keys(GROUP_LABEL) as FieldGroup[]).map((g) => (
        <optgroup key={g} label={GROUP_LABEL[g]}>{FIELDS.filter((f) => f.group === g).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>
      ))}
    </select>
  );
}

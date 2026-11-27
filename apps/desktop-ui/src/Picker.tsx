import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown } from "reicon-react";

export interface PickerOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

interface PickerProps<V extends string> {
  label: string;
  value: V;
  options: PickerOption<V>[];
  disabled: boolean;
  onChange: (value: V) => void;
  variant: "output" | "device" | "setting";
  hint?: string;
  unit?: string;
}

export function Picker<V extends string>({ label, value, options, disabled, onChange, variant, unit, hint }: PickerProps<V>) {
  const display = options.find(option => option.value === value)?.label ?? value;
  // The empty device ID means "system default"; Radix reserves the empty string for its placeholder.
  return (
    <Select.Root value={":" + value} disabled={disabled} onValueChange={key => {
      const option = options.find(item => item.value === key.slice(1));
      if (option) onChange(option.value);
    }}>
      <Select.Trigger className={`picker-trigger ${variant}-picker`} aria-label={label} title={hint ?? display}>
        {variant === "output" && <span className="picker-label">{label}</span>}
        <span className="picker-line">
          <Select.Value><span className="picker-value">{display}</span></Select.Value>
          {unit && <small>{unit}</small>}
          <Select.Icon asChild><ChevronDown size={14} /></Select.Icon>
        </span>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="picker-menu" position="popper" align={variant === "device" ? "end" : "start"}
          sideOffset={5} collisionPadding={8} aria-label={label}>
          <Select.Viewport className="picker-options">
            {options.map(option => (
              <Select.Item key={option.value} value={":" + option.value} disabled={option.disabled}
                textValue={option.label} className="picker-option">
                <Select.ItemText>{option.label}{unit && ` ${unit}`}</Select.ItemText>
                <Select.ItemIndicator><Check size={15} /></Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

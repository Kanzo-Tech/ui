import {
  NumberInput,
  NumberInputGroup,
  NumberInputDecrement,
  NumberInputIncrement,
  NumberInputInput,
  NumberInputLabel,
} from "@kanzo-tech/ui";

export default function Example() {
  return (
    <NumberInput className="w-40" defaultValue="3" min={1} max={5}>
      <NumberInputLabel>Party size</NumberInputLabel>
      <NumberInputGroup>
        <NumberInputInput />
        <NumberInputIncrement />
        <NumberInputDecrement />
      </NumberInputGroup>
    </NumberInput>
  );
}

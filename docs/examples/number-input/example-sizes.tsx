import {
  NumberInput,
  NumberInputGroup,
  NumberInputDecrement,
  NumberInputIncrement,
  NumberInputInput,
} from "@kanzo-tech/ui";

export default function Example() {
  return (
    <div className="flex w-40 flex-col gap-3">
      {(["sm", "md", "lg"] as const).map((size) => (
        <NumberInput defaultValue="3" key={size} min={0}>
          <NumberInputGroup size={size}>
            <NumberInputInput />
            <NumberInputIncrement />
            <NumberInputDecrement />
          </NumberInputGroup>
        </NumberInput>
      ))}
    </div>
  );
}

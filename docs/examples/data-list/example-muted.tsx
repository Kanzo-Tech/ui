import { DataList, DataListItem, DataListItemLabel, DataListItemValue } from "@kanzo-tech/ui";
import { board } from "@/example/quests";

const contract = board()[0]!;

/** A record set apart from the form around it: what is about to be posted, read back before it is. */
export default function Example() {
  return (
    <DataList className="w-full max-w-sm" variant="muted">
      <DataListItem>
        <DataListItemLabel>Contract</DataListItemLabel>
        <DataListItemValue className="break-all">{contract.id}</DataListItemValue>
      </DataListItem>
      <DataListItem>
        <DataListItemLabel>Posted</DataListItemLabel>
        <DataListItemValue>{contract.title}</DataListItemValue>
      </DataListItem>
    </DataList>
  );
}

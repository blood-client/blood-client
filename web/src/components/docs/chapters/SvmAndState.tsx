import { Chapter, partsOf } from "../Chapter";
import { Source } from "../Code";
import { Table } from "../Table";
import { A, C, Callout, P } from "../Text";

const Part = partsOf("svm-state");

export function SvmAndState() {
  return (
    <Chapter slug="svm-state">
      <Part id="tiers">
        <P>
          Three programs on one machine. All they know comes from Solana&apos;s own network: the blocks as they are made,
          and the snapshots that validators hand out.
        </P>
        <Table
          label="The three programs"
          head={["Program", "What it holds", "What it does"]}
          named={[1, 2]}
          widths="130px minmax(0,0.85fr) minmax(0,1.4fr)"
          rows={[
            [
              <C key="p">blood-node</C>,
              "The last blocks, the nodes it knows and the leader schedule, in memory",
              "Speaks gossip, takes in shreds over Turbine and repair, checks them and every signature, and sends transactions to the next leaders. Written in Blood.",
            ],
            [
              <C key="p">blood-svm</C>,
              "The accounts it works with, in memory",
              "Runs every transaction. Prices, candles, quotes and who paid whom come out of that. A transaction can be tried out here before it is sent. Written in Blood.",
            ],
            [
              <C key="p">blood-state</C>,
              "Every account of the last snapshot and the recorded blocks, on disk",
              "Takes in snapshots, knows at which slot each account is exact, and answers the RPC. Written in Blood.",
            ],
          ]}
        />
        <P>
          The node hands every block it has checked to the other two. The engine takes the accounts it needs from the
          database and goes on in memory from there.
        </P>
      </Part>

      <Part id="sbpf">
        <P>
          A program on Solana is an ELF file with sBPF code in it. The engine has its own virtual machine for them, in
          Blood, without a library of Solana. It reads versions 0 to 3 of the format, checks every instruction once
          when it loads a program, and then runs them one after the other.
        </P>
        <Table
          label="What a program finds in memory"
          head={["What", "Starts at", "How much"]}
          named={[1, 2]}
          widths="150px 170px minmax(0,1fr)"
          rows={[
            ["Its own code", <C key="a">0x1_0000_0000</C>, "Can be read, not changed"],
            ["The stack", <C key="a">0x2_0000_0000</C>, "64 frames of 4 KiB"],
            ["The heap", <C key="a">0x3_0000_0000</C>, "32 KiB, or up to 256 KiB if the transaction asks for it"],
            ["The input", <C key="a">0x4_0000_0000</C>, "The accounts of the instruction and its data"],
          ]}
        />
        <P>
          Every instruction costs one unit, and a call into the system costs more. A transaction can have at most
          1,400,000 units. When they are gone it fails, here as on Solana.
        </P>
        <Source name="charge" />
        <P>
          Firedancer, another client of Solana, keeps test vectors that every client has to pass: what goes in, and all that
          has to come out. All 9,531 of them for system calls and for the loader agree with this machine. 62 more are our
          own. One command in <C>svm/conformance</C> fetches the official ones and runs them.
        </P>
        <P>
          A JIT is written too: it turns a program into the machine code of the processor. It passes the test suite of
          Solana&apos;s own virtual machine, 435 of 435. The engine does not run on it yet.
        </P>
        <Callout look="open" title="Not there yet">
          <p>
            The engine has no bank hash of its own, because it holds only the accounts that blocks have named since it began.
            A second program, written in Blood too, runs every block in full, with what a block changes without a transaction:
            the leader&apos;s fees, the clock. The bank hash that it gets is held against the chain&apos;s:{" "}
            <A href="/replay">so many blocks in a row</A> have been the same. The prices and the
            RPC do not come from it yet. Until they do, a validator has to say the same about how a transaction ended, or two
            where the engine has no word.
          </p>
        </Callout>
      </Part>

      <Part id="database">
        <P>
          The accounts lie in 1,024 files, sorted by their address. What changes goes into a log beside them, and one file
          after the other is written anew with its changes in it. A question is answered fast if its answer lies in one
          stretch. That is why there are lists as well, each sorted for another question.
        </P>
        <Table
          label="What lies in the database"
          head={["What", "Sorted by", "What for"]}
          named={[1, 2]}
          widths="180px minmax(0,1fr) minmax(0,1.2fr)"
          dense
          rows={[
            ["Every account", "Address", <C key="q">getAccountInfo</C>],
            ["Token accounts of a wallet", "Owner, token account", <C key="q">getTokenAccountsByOwner</C>],
            ["Token accounts lent to somebody", "Delegate, token account", <C key="q">getTokenAccountsByDelegate</C>],
            ["Accounts of a program", "Program, address", <C key="q">getProgramAccounts</C>],
            ["Addresses inside an account", "Program, the place in the account, the address there", "The same with a filter"],
            ["Token accounts of a coin", "Coin, the largest amount first", <C key="q">getTokenLargestAccounts</C>],
            ["Blocks", "Slot, each packed as a whole", <C key="q">getBlock</C>],
            ["Signatures", "Signature", <C key="q">getTransaction</C>],
            ["Transactions of an address", "Address, the newest slot first", <C key="q">getSignaturesForAddress</C>],
          ]}
        />
        <P>
          An update is shown by changing one single pointer. Nothing that somebody is reading is ever overwritten, so all
          accounts in one answer are from the same slot.
        </P>
        <P>
          No block is thrown away. An hour after it was made it is written once more, in a form that takes a quarter of the
          room, and what that form tells has to be the same, word for word. Only then may the large one go. The days from
          before our own record come out of Solana&apos;s public block archive, the newest first. Every signature in them is
          checked, and they are written in the same small form.
        </P>
        <Source name="newestFirst" />
      </Part>

      <Part id="ingestion">
        <P>
          A snapshot is every account of the chain at one slot. A new validator loads one from a validator that is
          already running. We do the same.
        </P>
        <Table
          label="From a snapshot to every account"
          head={["Step", "What happens"]}
          widths="150px minmax(0,1fr)"
          rows={[
            ["Find it", "Validators that hand out snapshots are asked what they have."],
            ["Load it", "A full snapshot has more than 130 GB, packed. One thread unpacks it, the others cut the accounts out."],
            ["Sort it", "An account can be in it more than once, and only the newest version counts. The rows are sorted and written as finished files."],
            ["Compare it", "Solana keeps one sum over all of its accounts, and every snapshot names it. Ours has to be the same. Otherwise the snapshot is not used."],
            ["Keep it fresh", "About every minute the newest incremental snapshot goes on top. It has every account that was written since the full one, and the sum over all accounts at its slot."],
          ]}
        />
        <P>
          So after every update the sums are compared again. If they are equal, every account is right, not just those
          that came in. These are other people&apos;s validators: there is one download at a time, and on average it is no
          more than 8 MB a second.
        </P>
      </Part>

      <Part id="hydration">
        <P>
          A block says which accounts it could write, but not what it wrote. So two slots matter for every answer:{" "}
          <strong className="font-semibold text-white">X</strong>, the slot of the newest snapshot, and{" "}
          <strong className="font-semibold text-white">C</strong>, the last slot up to which we have every block since
          X.
        </P>
        <Table
          label="Which slot an answer carries"
          head={["The account", "The answer"]}
          widths="minmax(0,1.3fr) minmax(0,1fr)"
          rows={[
            ["No block since X could have written it", "Its value, exact at C"],
            ["A block since X could have written it, and our engine is sure of it", "Its value after the newest block. With finalized only if that block is final"],
            ["A block since X could have written it, and our engine is not sure", "The value of the snapshot, exact at X"],
            ["Several at once", "All of them as they were at one slot"],
            ["A list: the accounts of a program, the holders of a coin", "The list as it was at X"],
            ["Not known, or X lies more than 1,500 slots back", <>The error <C>-32016</C></>],
          ]}
        />
        <P>
          The slot stands in every answer as <C>context.slot</C>. With <C>minContextSlot</C> an older one is an error.
          All answers: <A href="/docs/rpc-api">Blood RPC</A>.
        </P>
      </Part>
    </Chapter>
  );
}

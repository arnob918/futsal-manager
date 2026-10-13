"use client";

import * as React from "react";
import { Loader2, MapPin, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import { deleteMatch } from "@/app/(actions)/matchActions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { parseAsLocalDate, prettyDateTime } from "@/lib/format";

export type UnsettledMatch = {
  id: string;
  date: string; // ISO (serialized from server)
  location: string | null;
  participantCount: number;
};

export default function UnsettledMatches({
  matches,
}: {
  matches: UnsettledMatch[];
}) {
  const [target, setTarget] = React.useState<UnsettledMatch | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);

  // Computed once per render pass rather than per row.
  const nowTs = React.useMemo(() => Date.now(), []);

  const handleDelete = async () => {
    if (!target) return;
    setIsDeleting(true);
    try {
      const res = await deleteMatch(target.id);
      if (res.ok) {
        toast.success("Match deleted");
      } else {
        toast.error("Couldn't delete the match", { description: res.error });
      }
      setTarget(null);
    } catch (e: any) {
      toast.error("Couldn't delete the match", {
        description: e?.message || "Something went wrong.",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const targetDate = target ? prettyDateTime(parseAsLocalDate(target.date)) : "";

  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle>Unsettled matches</CardTitle>
        <CardDescription>
          Remove a match that was created by mistake or called off. Settled
          matches can&apos;t be deleted.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {matches.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No unsettled matches
          </p>
        ) : (
          <ul className="divide-y">
            {matches.map((m) => {
              const date = parseAsLocalDate(m.date);
              const upcoming = date.getTime() >= nowTs;

              return (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium">
                        {prettyDateTime(date)}
                      </p>
                      <Badge variant={upcoming ? "secondary" : "outline"}>
                        {upcoming ? "Upcoming" : "Past"}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="flex min-w-0 items-center gap-1">
                        <MapPin className="size-3.5 shrink-0" />
                        <span className="truncate">{m.location || "—"}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <Users className="size-3.5" />
                        {m.participantCount}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 text-destructive hover:text-destructive"
                    aria-label={`Delete match on ${prettyDateTime(date)}`}
                    onClick={() => setTarget(m)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      <Dialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this match?</DialogTitle>
            <DialogDescription>
              {targetDate}
              {target?.location ? ` at ${target.location}` : ""} will be
              removed
              {target && target.participantCount > 0
                ? `, along with ${target.participantCount} ${
                    target.participantCount === 1 ? "player" : "players"
                  } who joined it`
                : ""}
              . This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="ghost"
              onClick={() => setTarget(null)}
              disabled={isDeleting}
              className="h-11 sm:h-9"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={isDeleting}
              className="h-11 sm:h-9"
            >
              {isDeleting && <Loader2 className="size-4 animate-spin" />}
              Delete match
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

import { Copy, History, Pencil, Send, Trash2, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { SpeechTarget } from "../../lib/mascot-send";
import type { SpeechEntry } from "../../lib/speech-history";
import { cn } from "../../lib/utils";

export type SpeechBubbleProps = {
	text: string;
	onTextChange: (text: string) => void;
	targets: SpeechTarget[];
	targetKey: string;
	onTargetChange: (key: string) => void;
	/** Only called from the Send button; nothing is ever sent automatically. */
	onSend: () => Promise<void>;
	onCopy: () => void;
	onDelete: () => void;
	onClose: () => void;
	history: SpeechEntry[];
	onPickHistory: (entry: SpeechEntry) => void;
	status?: string;
};

export function SpeechBubble({
	text,
	onTextChange,
	targets,
	targetKey,
	onTargetChange,
	onSend,
	onCopy,
	onDelete,
	onClose,
	history,
	onPickHistory,
	status,
}: SpeechBubbleProps) {
	const { t } = useTranslation();
	const textarea = useRef<HTMLTextAreaElement>(null);
	const [sending, setSending] = useState(false);
	const [feedback, setFeedback] = useState("");
	const [showHistory, setShowHistory] = useState(false);
	const empty = text.trim() === "";
	const target = targets.find((item) => item.key === targetKey);

	const send = async () => {
		if (empty || !target || sending) return;
		setSending(true);
		setFeedback("");
		try {
			await onSend();
			setFeedback(t("mascotWidget.sent"));
		} catch (error) {
			setFeedback(t("mascotWidget.sendFailed", { reason: error instanceof Error ? error.message : String(error) }));
		} finally {
			setSending(false);
		}
	};

	return (
		<section
			aria-label={t("mascotWidget.bubbleTitle")}
			className="relative flex w-full flex-col gap-2 rounded-xl border border-border bg-popover p-2.5 text-popover-foreground shadow-lg"
			data-testid="speech-bubble"
		>
			<header className="flex items-center justify-between gap-2">
				<span className="text-caption font-semibold">{t("mascotWidget.bubbleTitle")}</span>
				<div className="flex items-center gap-0.5">
					<BubbleButton label={t("mascotWidget.history")} onClick={() => setShowHistory((open) => !open)} pressed={showHistory}>
						<History />
					</BubbleButton>
					<BubbleButton label={t("mascotWidget.close")} onClick={onClose}>
						<X />
					</BubbleButton>
				</div>
			</header>
			{showHistory ? (
				<ul aria-label={t("mascotWidget.history")} className="max-h-28 overflow-y-auto rounded-md border border-border text-caption">
					{history.length === 0 ? (
						<li className="px-2 py-1.5 text-muted-foreground">{t("mascotWidget.historyEmpty")}</li>
					) : (
						history.map((entry) => (
							<li key={entry.id}>
								<button
									className="w-full truncate px-2 py-1 text-left hover:bg-accent"
									onClick={() => {
										onPickHistory(entry);
										setShowHistory(false);
									}}
									title={entry.text}
									type="button"
								>
									{entry.text}
								</button>
							</li>
						))
					)}
				</ul>
			) : null}
			<textarea
				aria-label={t("mascotWidget.text")}
				className="min-h-24 w-full resize-none rounded-md border border-border bg-background p-2 text-body leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onChange={(event) => onTextChange(event.currentTarget.value)}
				placeholder={t("mascotWidget.placeholder")}
				ref={textarea}
				value={text}
			/>
			{status ? <p className="text-caption text-muted-foreground">{status}</p> : null}
			<label className="flex items-center gap-2 text-caption text-muted-foreground">
				<span className="shrink-0">{t("mascotWidget.target")}</span>
				<select
					aria-label={t("mascotWidget.target")}
					className="min-w-0 flex-1 rounded-md border border-border bg-background px-1.5 py-1 text-caption text-foreground"
					disabled={targets.length === 0}
					onChange={(event) => onTargetChange(event.currentTarget.value)}
					value={target ? targetKey : ""}
				>
					{targets.length === 0 ? <option value="">{t("mascotWidget.noTarget")}</option> : null}
					{targets.map((item) => (
						<option key={item.key} value={item.key}>
							{item.kind === "new-task"
								? t("mascotWidget.newTaskIn", { project: item.projectName })
								: `${item.title} · ${item.projectName}`}
						</option>
					))}
				</select>
			</label>
			<footer className="flex items-center gap-1">
				<BubbleButton disabled={empty} label={t("mascotWidget.copy")} onClick={onCopy} withText>
					<Copy />
				</BubbleButton>
				<BubbleButton label={t("mascotWidget.edit")} onClick={() => textarea.current?.focus()} withText>
					<Pencil />
				</BubbleButton>
				<BubbleButton disabled={empty} label={t("mascotWidget.delete")} onClick={onDelete} withText>
					<Trash2 />
				</BubbleButton>
				<button
					className="ml-auto inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-caption font-semibold text-primary-foreground disabled:opacity-40 [&_svg]:size-icon-sm"
					disabled={empty || !target || sending}
					onClick={() => void send()}
					type="button"
				>
					<Send aria-hidden="true" />
					{t("mascotWidget.send")}
				</button>
			</footer>
			{feedback ? (
				<p className="text-caption text-muted-foreground" role="status">
					{feedback}
				</p>
			) : null}
		</section>
	);
}

function BubbleButton({
	children,
	disabled,
	label,
	onClick,
	pressed,
	withText,
}: {
	children: ReactNode;
	disabled?: boolean;
	label: string;
	onClick: () => void;
	pressed?: boolean;
	withText?: boolean;
}) {
	return (
		<button
			aria-label={label}
			aria-pressed={pressed}
			className={cn(
				"inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-caption text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-icon-sm",
				pressed && "bg-accent text-foreground",
			)}
			disabled={disabled}
			onClick={onClick}
			title={label}
			type="button"
		>
			{children}
			{withText ? <span>{label}</span> : null}
		</button>
	);
}

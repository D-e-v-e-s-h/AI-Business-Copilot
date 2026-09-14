/**
 * Minimal shared UI foundation - the six components the architecture names:
 * Button, Input, Card, Dialog, Table, Badge.
 *
 * Consumed by both the dashboard and the widget, so nothing here may assume a
 * document-level stylesheet, a global CSS reset or a portal target: the widget
 * renders inside a Shadow DOM where none of those reach.
 */

export { Badge } from "./badge";
export type { BadgeProps, BadgeTone } from "./badge";
export { Button } from "./button";
export type { ButtonProps, ButtonVariant } from "./button";
export { Card } from "./card";
export type { CardProps } from "./card";
export { Dialog } from "./dialog";
export type { DialogProps } from "./dialog";
export { Input } from "./input";
export type { InputProps } from "./input";
export { Table } from "./table";
export type { TableColumn, TableProps } from "./table";
export { tokens } from "./tokens";

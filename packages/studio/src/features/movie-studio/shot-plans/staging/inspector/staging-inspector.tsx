import type { ComponentType } from 'react';
import type { CastStandIn } from '@gorenku/studio-core/client';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/tabs';
import type { StagingSelection } from '../staging-selection';
import { CameraInspector } from './camera-inspector';
import { DescriptionEditor } from './description-editor';
import { EditInspector } from './edit-inspector';
import { FigureInspector } from './figure-inspector';
import type { InspectorContext } from './inspector-parts';
import { ObjectInspector } from './object-inspector';
import { SetPieceInspector } from './set-piece-inspector';

interface SelectionInspectorProps {
  context: InspectorContext;
  pickKey: string;
  setLocked: boolean;
  onToggleSetLock(): void;
  writeCastStandIn(castMemberId: string, standIn: CastStandIn): Promise<void>;
}

/** One inspector per kind of selection. */
const SELECTION_INSPECTORS: Record<StagingSelection['kind'], ComponentType<SelectionInspectorProps>> = {
  edit: ({ context }) => <EditInspector context={context} />,
  figure: ({ context, pickKey, writeCastStandIn }) => <FigureInspector context={context} figureKey={pickKey} writeCastStandIn={writeCastStandIn} />,
  camera: ({ context, pickKey }) => <CameraInspector context={context} cameraKey={pickKey} />,
  object: ({ context, pickKey }) => <ObjectInspector context={context} objectKey={pickKey} />,
  setPiece: ({ context, pickKey, setLocked, onToggleSetLock }) => (
    <SetPieceInspector context={context} pieceKey={pickKey} setLocked={setLocked} onToggleSetLock={onToggleSetLock} />
  ),
};

export function StagingInspector(props: {
  context: InspectorContext;
  selection: StagingSelection | null;
  setLocked: boolean;
  onToggleSetLock(): void;
  writeCastStandIn(castMemberId: string, standIn: CastStandIn): Promise<void>;
}) {
  const Inspector = props.selection ? SELECTION_INSPECTORS[props.selection.kind] : null;
  return (
    <Tabs defaultValue='selection' className='flex min-h-0 flex-1 flex-col'>
      <TabsList className='w-full'>
        <TabsTrigger value='selection' className='flex-1'>Selection</TabsTrigger>
        <TabsTrigger value='description' className='flex-1'>Description</TabsTrigger>
      </TabsList>
      <TabsContent value='selection' className='min-h-0 flex-1 overflow-y-auto pr-1'>
        {Inspector && props.selection ? (
          <Inspector
            context={props.context}
            pickKey={props.selection.key}
            setLocked={props.setLocked}
            onToggleSetLock={props.onToggleSetLock}
            writeCastStandIn={props.writeCastStandIn}
          />
        ) : (
          <p className='pt-6 text-center text-xs text-muted-foreground'>Select the edit, a camera, a figure, a prop or a set piece.</p>
        )}
      </TabsContent>
      <TabsContent value='description' className='min-h-0 flex-1'>
        <DescriptionEditor context={props.context} />
      </TabsContent>
    </Tabs>
  );
}

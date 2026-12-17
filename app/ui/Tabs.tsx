export interface TabsProps< Id extends string = string > {
	tabs: readonly { id: Id; label: string }[];
	active: Id;
	onChange: ( id: Id ) => void;
}

/** A view switcher. Toggle buttons rather than ARIA tabs, because callers filter one region instead of owning tab panels. */
export function Tabs< Id extends string = string >( { tabs, active, onChange }: TabsProps< Id > ) {
	return (
		<div className="sa-tabs" role="group">
			{ tabs.map( ( tab ) => (
				<button
					key={ tab.id }
					type="button"
					className="sa-tab"
					aria-pressed={ tab.id === active }
					onClick={ () => onChange( tab.id ) }
				>
					{ tab.label }
				</button>
			) ) }
		</div>
	);
}

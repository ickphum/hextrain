import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HexGrid, Layout, Hexagon, GridGenerator, Text, HexUtils } from 'react-hexgrid';
import PropTypes from 'prop-types';

import './App.css';
import './hexcolours.css';

// Replace the import line with:
const invoke = window.__TAURI__?.core?.invoke;
// Native open/save/message dialogs (tauri-plugin-dialog; global because withGlobalTauri is on)
const dialog = window.__TAURI__?.dialog;

const Profile = {
    CONE:       'Cone',
    SPIKE:      'Spike',
    DOME:       'Dome',
    FLAT:       'Flat'
};
const TextMode = {
    none:       'None',
    heights:    'Heights',
    both:       'Heights + Keys'
};
const TextModes = Object.keys( TextMode ).map( value => ({ value, label: TextMode[ value ] }) );

// Older save files stored showText as a boolean.
const normaliseTextMode = v => v === true ? 'both' : v in TextMode ? v : 'none';

const Profiles = Object.keys( Profile ).map( value => ({ value, label: Profile[ value ] }) );
const Area = {
    hexagon:                    'hexagon',
    // ring:                       'Ring', needs (hex,size) as args
    triangle:                   'triangle',
    // parallelogram:              'Parallelogram', needs ( q1, q2, r1, r2 ) as args
    rectangle:                  'rectangle',
    orientedRectangle:          'orientedRectangle'
};
const Areas = Object.keys( Area ).map( value => ({ value, label: Area[ value ] }) );

// these are the heights of the rings outside the central hex, so for size 0, there are no heights.
// the central hex is always pen size + 1.
const profileHeights = {
    CONE: [
        [],
        [ 1 ],
        [ 2, 1 ],
        [ 3, 2, 1 ],
        [ 4, 3, 2, 1 ],
        [ 5, 4, 3, 2, 1 ]
    ],
    SPIKE: [
        [],
        [ 1 ],
        [ 1, 1 ],
        [ 2, 1, 1 ],
        [ 3, 2, 1, 1 ],
        [ 3, 2, 1, 1, 1 ]
    ],
    DOME: [
        [],
        [ 2 ],
        [ 3, 2 ],
        [ 4, 3, 2 ],
        [ 5, 4, 4, 3 ],
        [ 6, 6, 5, 5, 3 ]
    ],
    FLAT: [
        [],
        [ 2 ],
        [ 3, 3 ],
        [ 4, 4, 4 ],
        [ 5, 5, 5, 5 ],
        [ 6, 6, 6, 6, 6 ]
    ]
};

function Button( props ) {
    const { label, onClick, fontSize = 16, padding = 8, disabled, className = '', title } = props;

    return <div 
        title={title}
        className={`button flexRow ${disabled ? 'disabled' : ''} ${className}`}
        onClick={disabled ? null : onClick} 
        style={{ alignItems: 'center', justifyContent: 'center', fontSize, paddingTop: padding, paddingBottom: padding }}
    >
        <span className="material-symbols-outlined">{label}</span>
    </div>;
}
Button.propTypes = {
    label:      PropTypes.string.isRequired,
    onClick:    PropTypes.func.isRequired,
    fontSize:   PropTypes.number,
    padding:    PropTypes.number,
    disabled:   PropTypes.bool,
    className:  PropTypes.string,
    title:      PropTypes.string
};

function NumberField( props ) {
    const { label, value, setValue, min, max, increment = 1 } = props;

    return <div className='flexRow border1' style={{ alignItems: 'center', paddingLeft: 8 }}>
        <span style={{ minWidth: 60 }}>{label}: {value}</span>

        <div className='flexColumn'>
            <Button 
                className='small'
                label='+' 
                fontSize={12} 
                padding={2} 
                onClick={() => setValue( value + increment )}
                disabled={max != null && value >= max}
            />
            <Button 
                className='small'
                label='-' 
                fontSize={12} 
                padding={2} 
                onClick={() => setValue( value - increment )}
                disabled={min != null && value <= min}
            />
        </div>
    </div>;
}
NumberField.propTypes = {
    label:      PropTypes.string.isRequired,
    value:      PropTypes.number.isRequired,
    setValue:   PropTypes.func.isRequired,
    min:        PropTypes.number,
    max:        PropTypes.number,
    increment:  PropTypes.number
};

function Switch( props ) {
    const { label, value, setValue } = props;

    return <div className='flexRow border1' style={{ alignItems: 'center', paddingLeft: 8, paddingRight: 8 }}>
        <span >{label}: {value}</span>

        <Button 
            className={`small ${value ? 'switchedOn' : ''}`}
            label={value ? '\u{2714}' : '\u{2800}'} 
            fontSize={12} 
            padding={2} 
            onClick={() => setValue( old => !old )}
        />
    </div>;
}
Switch.propTypes = {
    label:      PropTypes.string.isRequired,
    value:      PropTypes.number.isRequired,
    setValue:   PropTypes.func.isRequired,
    min:        PropTypes.number,
    max:        PropTypes.number,
    increment:  PropTypes.number
};

function Dropdown( props ) {
    const { label, value, options, onChange } = props;

    return <div className='flexColumn'>
        <div>{label}</div>
        <div style={{ flexGrow: 1 }}>
            <select name={label} id={label} value={value} onChange={e => onChange( e.target.value )}>
                {options.map( o => ( <option key={o.value} value={o.value}>{o.label}</option> ) )}
            </select>
        </div>
    </div>;
}
Dropdown.propTypes = {
    label:          PropTypes.string.isRequired,
    value:          PropTypes.string.isRequired,
    options:        PropTypes.array.isRequired,
    onChange:       PropTypes.func.isRequired
};

const HT_FILTERS = [ { name: 'HexTerrain', extensions: [ 'ht' ] } ];

// Where the Open and Save As dialogs start until a file has been opened or saved.
const DEFAULT_DIR = '/home/ikm/git/openscad';

const baseName = path => path.split( /[\\/]/ ).pop();

// The save dialog doesn't add the extension for us, and Open only offers .ht files,
// so make sure anything we save can be opened again.
const withHtExtension = path => /\.ht$/i.test( path ) ? path : `${path}.ht`;

// 2x2 grid of file buttons: Clear and Open in the first column, Save and Save As in the second.
// grid-auto-flow: column fills each column top to bottom, so the order below is column-major.
function FileButtons( props ) {
    const { onClear, onOpen, onSave, onSaveAs } = props;

    return <div
        style={{
            display:             'grid',
            gridTemplateColumns: 'auto auto',
            gridTemplateRows:    'auto auto',
            gridAutoFlow:        'column',
            gap:                 2,
            marginRight:         8
        }}
    >
        <Button label="clear_all"   title="Clear"      onClick={onClear}  fontSize={18} padding={3}/>
        <Button label="folder_open" title="Open..."    onClick={onOpen}   fontSize={18} padding={3}/>
        <Button label="save"        title="Save"       onClick={onSave}   fontSize={18} padding={3}/>
        <Button label="save_as"     title="Save As..." onClick={onSaveAs} fontSize={18} padding={3}/>
    </div>;
}
FileButtons.propTypes = {
    onClear:    PropTypes.func.isRequired,
    onOpen:     PropTypes.func.isRequired,
    onSave:     PropTypes.func.isRequired,
    onSaveAs:   PropTypes.func.isRequired
};

function axialToOddR( hex ) {
    const parity = hex.r & 1;
    const col = hex.q + ( hex.r - parity ) / 2;
    const row = hex.r;
    return [ col, row ];
}

function axialToEvenR( hex ) {
    const parity = hex.r & 1;
    const col = hex.q + ( hex.r + parity ) / 2;
    const row = hex.r;
    return [ col, row ];
}

function getCoordMins( rawCoords ) {
    let [ minCol, minRow ] = rawCoords[ 0 ];
    let minColRow = minRow;
    rawCoords.forEach( pair => {
        minCol = Math.min( minCol, pair[ 0 ]);
        if ( pair[ 0 ] < minCol )
        {
            minCol = pair[ 0 ];
            minColRow = pair[ 1 ];
        }
        minRow = Math.min( minRow, pair[ 1 ]);
    });
    return [ minCol, minRow, minColRow ];
}

function convertToHeights( hexagons, hexData ) {

    // the col/row coords will come in with negative values, if that's how the hex layout was done (quite likely).
    // we want to convert these to arrays so we need to know the min value for cols and rows, then we can adjust.

    let rawCoords = Object.values( hexagons ).map( hex => ([ ...axialToOddR( hex ), hex.data.key ]) );
    let [ minCol, minRow, minColRow ] = getCoordMins( rawCoords );

    // we converted using axialToOddR by default; if the minimum column falls on an odd row,
    // re-convert using axialToEvenR
    if ( !( ( minColRow - minRow ) & 1 ) )
    {
        rawCoords = Object.values( hexagons ).map( hex => ([ ...axialToEvenR( hex ), hex.data.key ]) );
        [ minCol, minRow ] = getCoordMins( rawCoords );
    }
    
    const rows = [];
    rawCoords.forEach( coord => {
        const [ col, row ] = [ coord[ 0 ] - minCol + ( ( coord[ 1 ] - minRow ) % 2 ? 0 : 1 ), coord[ 1 ] - minRow ];
        if ( !rows[ row ])
            rows[ row ] = [];
        rows[ row ][ col ] = hexData[ coord[ 2 ] ]?.height ?? 0;
    });

    // the longest row defines the sideLen and we have to send that many heights for each row, 
    // filling in missing cells with 0
    const sideLen = Math.max( ...rows.map( row => row.length ) );
    
    const heights = [];
    rows.forEach( ( row, r ) => {
        for ( let c = 0; c < sideLen; c++ ) 
            heights[ r * sideLen + c ] = row[ c ] ?? 0;
    });

    return { heights, sideLen };
}

const postRender = async ( hexagons, hexData ) => {
    const { heights, sideLen } = convertToHeights( hexagons, hexData );
    if ( invoke ) 
    {
        try {
            await invoke( 'write_scad', { heights, sidelen: sideLen });
        } catch ( err ) {
            console.error( 'write_scad failed:', err );
        }
    }
    else
        console.log( `no invoke` );
};

const changeHexHeight = ( hex, delta, increment ) => increment > 0

    // use the biggest possible newHeight, so the tip of a cone doesn't get wiped when we
    // move away and the trailing edge of the cone rolls over it
    ? hex?.newHeight != null
        ? Math.max( hex.newHeight, ( hex?.height ?? 0 ) + ( delta * increment ) )
        : ( hex?.height ?? 0 ) + ( delta * increment )
        
    // similarly, use the smallest possible newHeight but it's trickier because we can't default missing heights
    // to 0, because that will always be the min. If there's no existing height, new height is 0.
    : increment < 0 
        ? hex?.height 
            ? hex.newHeight != null
                ? Math.min( hex.newHeight, Math.max( 0, hex.height + ( delta * increment ) ) )
                : Math.max( 0, hex.height + ( delta * increment ) )
            : 0

        // ctrl sets the height without regard to the old height, just uses the pen size; best use for this is to set a flat area inside
        // established terrain, and then you can build on that with the same pen size but different profiles to produce a regular structure.
        : delta;

const makeKey = hex => `${hex.q}:${hex.r}:${hex.s}`;

const keyRegex = /([-0-9]+):([-0-9]+):([-0-9]+)/;
const unMakeKey = key => {
    const groups = keyRegex.exec( key );
    if ( !groups )
        throw new Error( `cannot unmake key ${key}` );
    return { q: Number( groups[ 1 ]), r: Number( groups[ 2 ]), s: Number( groups[ 3 ]) };
};

// Colours are assigned by height band. The interval covered by each band is the smallest entry
// in BAND_INTERVALS that gives no more than MAX_BANDS bands above the first, so there are never
// too many colours to tell apart: lower MAX_BANDS for fewer, broader bands, raise it for more.
// The palette itself lives in hexcolours.css.
const BAND_INTERVALS = [ 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000 ];
const MAX_BANDS = 10;

// Memoised hex cell — only re-renders when its own data changes.
// Receives pre-computed primitive props so React.memo's shallow compare works.
const HexCell = React.memo( function HexCell({
    hex, i, hexSize, textMode,
    height, newHeight, pen, linePos,
    onMouseDown, onMouseUp, onMouseEnter, onMouseLeave
}) {
    // Height is shown as an opaque colour computed in CSS (see hexcolours.css) from these
    // custom properties and --interval / --maxband, which are set once on the grid container.
    const displayHeight = newHeight ?? height ?? 0;

    // Same precedence as before: the pen wins over the line preview.
    const stateClass = pen
        ? 'pen'
        : linePos != null
            ? 'line'
            : '';
    // Hexagon applies className to its outer <g>, not the polygon, so hexcolours.css targets
    // `.hexcell polygon`. (cellClassName is not a prop of react-hexgrid 2.0.1.)
    const groupClassName = `hexcell ${newHeight ? 'newHeight' : ''} ${stateClass}`;
    const heightVars = { '--h': displayHeight };

    return (
        <Hexagon
            className={groupClassName}
            key={i}
            q={hex.q}
            r={hex.r}
            s={hex.s}
            cellStyle={{
                ...heightVars,
                '--pen': pen ?? 0
            }}
            onMouseDown={onMouseDown}
            onMouseUp={onMouseUp}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            data={{ ...hex.data }}
        >
            {textMode !== 'none' && <Text
                className='mainText hexlabel'
                style={{
                    ...heightVars,
                    fontSize:   hexSize * 0.4
                }}
            >
                {newHeight != null ? `${height ?? 0}-${newHeight ?? ''}` : height}
            </Text>}
            {textMode === 'both' && <Text
                y={hexSize / 2}
                className='subtext hexlabel'
                style={{
                    ...heightVars,
                    fontSize:   hexSize * 0.4
                }}
            >{hex.data.key}</Text>}
        </Hexagon>
    );
});
HexCell.propTypes = {
    hex:            PropTypes.object.isRequired,
    i:              PropTypes.number.isRequired,
    hexSize:        PropTypes.number.isRequired,
    textMode:       PropTypes.oneOf( Object.keys( TextMode ) ).isRequired,
    height:         PropTypes.number,
    newHeight:      PropTypes.number,
    pen:            PropTypes.number,
    linePos:        PropTypes.number,
    onMouseDown:    PropTypes.func.isRequired,
    onMouseUp:      PropTypes.func.isRequired,
    onMouseEnter:   PropTypes.func.isRequired,
    onMouseLeave:   PropTypes.func.isRequired
};

// import { useEffect, useRef, useState } from 'react';

function useElementSize() {
    const ref = useRef( null );
    const [ size, setSize ] = useState({ width: 0, height: 0 });

    useEffect( () => {
        const el = ref.current;
        if ( !el )
            return undefined;

        const observer = new ResizeObserver( entries => {
            const { width, height } = entries[ 0 ].contentRect;
            setSize({ width: Math.floor( width ), height: Math.floor( height ) });
        });
        observer.observe( el );
        return () => observer.disconnect();
    }, []);

    return [ ref, size ];
}

// todo
// fill button
// change area shape
//      hexagon(size) - side length is size + 1
//      ring(hex, size) - ring is 1 hex wide
//      triangle(size) - side length is size + 1
//      parallelogram( q1, q2, r1, r2 ) -   horiz range is q1 to q2, vert range is r1 to r2; define as horiz x vert
//                                          and center around 0
//      rectangle( horiz, vert )        -   x/y aligned rectangle, even rows indented to right
//      orientedRectangle( horiz, vert ) -  rectangle whose vertical is aligned with r axis, ie running down to the right
// change tool profile ( cone/spike/dome ) 
// change tool power/impact
// (all the above refers to terrain shaping)
// structures; circles, lines, ?
// structures can have a different set of heights?

// eslint-disable-next-line max-statements
function App() {
    const currentHexRef = useRef( null );

    const [ size, setSize ] = useState( 4 );
    const [ penSize, setPenSize ] = useState( 1 );
    const [ profile, setProfile ] = useState( Profiles[ 0 ].value );
    const [ area, setArea ] = useState( Areas[ 2 ].value );
    const [ heightLimit, setHeightLimit ] = useState( penSize + 1 );
    const [ widthLimit, setWidthLimit ] = useState( penSize );
    const [ hexSize, setHexSize ] = useState( 50 );
    const [ textMode, setTextMode ] = useState( 'both' );
    const [ lineStart, setLineStart ] = useState( null );
    const [ draggedHexes, setDraggedHexes ] = useState( null );
    const [ increment, setIncrement ] = useState( null );
    // Full path of the file we last opened or saved; null until then (Save then acts as Save As).
    const [ filePath, setFilePath ] = useState( null );
    // Temporary notification text (null when hidden), cleared automatically by showToast.
    const [ toast, setToast ] = useState( null );
    const toastTimerRef = useRef( null );

    
    // --- Split state ---
    // hexData: persisted heights only { [key]: { height } }
    //   Changes only on mouse-up, undo, fill, clear, load.
    const [ hexData, setHexData ] = useState({});

    // penData: which cells are under the pen right now { [key]: penIntensity (0-1) }
    //   Changes on every mouse-move but only touches a small number of cells.
    const [ penData, setPenData ] = useState({});

    // newHeightData: preview heights during an active drag { [key]: newHeight }
    //   Changes during drag, cleared on mouse-up.
    const [ newHeightData, setNewHeightData ] = useState({});

    // lineData: line preview during alt-drag { [key]: linePos }
    //   Changes during alt-drag, cleared on mouse-up.
    const [ lineData, setLineData ] = useState({});

    const [ undoStack, setUndoStack ] = useState([ '{}' ]);

    const [ hexagons, setHexagons ] = useState(
        GridGenerator[ area ]( size, size ).map( hex => ({ ...hex, data: { key: makeKey( hex ) } }) )
    );

    const hexagonsRef = useRef( hexagons );

    const hexList = useMemo( () => {
        console.log( 'recalc hexList', hexagons.length );
        hexagonsRef.current = hexagons;
        return Object.values( hexagons );
    }, [ hexagons ]);

    // refs so mouse handlers can read current values without being re-created
    const penSizeRef       = useRef( penSize );
    const profileRef       = useRef( profile );
    const heightLimitRef   = useRef( heightLimit );
    const widthLimitRef    = useRef( widthLimit );
    const hexDataRef       = useRef( hexData );
    const incrementRef     = useRef( increment );
    const lineStartRef     = useRef( lineStart );
    const draggedHexesRef  = useRef( draggedHexes );

    useEffect( () => { penSizeRef.current      = penSize;      }, [ penSize ]);
    useEffect( () => { profileRef.current      = profile;      }, [ profile ]);
    useEffect( () => { heightLimitRef.current  = heightLimit;  }, [ heightLimit ]);
    useEffect( () => { widthLimitRef.current   = widthLimit;   }, [ widthLimit ]);
    useEffect( () => { hexDataRef.current      = hexData;      }, [ hexData ]);
    useEffect( () => { incrementRef.current    = increment;    }, [ increment ]);
    useEffect( () => { lineStartRef.current    = lineStart;    }, [ lineStart ]);
    useEffect( () => { draggedHexesRef.current = draggedHexes; }, [ draggedHexes ]);

    // Ref mirror of newHeightData so computeNewHeights can read it without
    // closing over the state value — this breaks the recreation chain that
    // causes all HexCells to re-render on every hover (setPenData → App
    // re-renders → computeNewHeights recreated → applyNewHeights recreated
    // → doMouseEnter recreated → React.memo bypassed for every cell).
    const newHeightDataRef = useRef({});
    useEffect( () => { newHeightDataRef.current = newHeightData; }, [ newHeightData ]);

    // Cache ring offsets as relative {dq,dr,ds} vectors so computePenKeys and
    // computeNewHeights don't need to call GridGenerator.ring() on every mouse move.
    // Only recomputed when penSize or widthLimit changes.
    const ringOffsetsRef = useRef([]);
    useEffect( () => {
        // ringOffsetsRef.current[radius] = array of {dq,dr,ds} for that ring
        const origin = { q: 0, r: 0, s: 0 };
        const offsets = [];
        for ( let radius = 1; radius <= penSize && radius <= widthLimit; radius++ ) {
            offsets[ radius ] = GridGenerator.ring( origin, radius )
                .map( h => ({ dq: h.q, dr: h.r, ds: h.s }) );
        }
        ringOffsetsRef.current = offsets;
    }, [ penSize, widthLimit ]);

    // --- Pen overlay (mouse-move only, no heights) ---

    const clearPens = useCallback( () => {
        setPenData({});
        setLineData({});
    }, []);

    // Compute which keys are in the pen area and their intensities.
    // Returns { [key]: intensity } for centre + rings.
    // Uses pre-cached ring offsets to avoid GridGenerator.ring() allocation on every move.
    const computePenKeys = useCallback( hex => {
        const ps      = penSizeRef.current;
        const wl      = widthLimitRef.current;
        const offsets = ringOffsetsRef.current;
        const result  = { [ makeKey( hex ) ]: 1 };
        for ( let radius = 1; radius <= ps && radius <= wl; radius++ ) {
            const intensity = 1 - radius * ( 1 / ( ps + 1 ) );
            offsets[ radius ].forEach( ({ dq, dr, ds }) => {
                result[ `${hex.q + dq}:${hex.r + dr}:${hex.s + ds}` ] = intensity;
            });
        }
        return result;
    }, []);

    // Update pen highlight only — called on every mouse-enter, no button pressed.
    const updatePenOverlay = useCallback( hex => {
        setPenData( computePenKeys( hex ) );
    }, [ computePenKeys ]);

    // Update line preview during alt-drag.
    const updateLineOverlay = useCallback( ( hex, lineStart ) => {
        const distance = HexUtils.distance( lineStart, hex );
        const step = 1.0 / Math.max( distance, 1 );
        const result = {};
        for ( let i = 0; i <= distance; i++ )
            result[ makeKey( HexUtils.round( HexUtils.hexLerp( lineStart, hex, step * i ) ) ) ] = i;
        setLineData( result );
        setPenData( computePenKeys( hex ) );
    }, [ computePenKeys ]);

    // --- New-height preview (during drag) ---

    const computeNewHeights = useCallback( ( hex, inc ) => {
        const ps      = penSizeRef.current;
        const wl      = widthLimitRef.current;
        const hl      = heightLimitRef.current;
        const prof    = profileRef.current;
        const old     = hexDataRef.current;
        const newH    = newHeightDataRef.current; // ref instead of state — breaks recreation chain
        const offsets = ringOffsetsRef.current;
        const ringHeights = profileHeights[ prof ][ ps ];
        const t0 = performance.now();
        const hexKey = makeKey( hex );
        const result = {
            [ hexKey ]: changeHexHeight(
                { height: old[ hexKey ]?.height, newHeight: newH[ hexKey ] },
                Math.min( ps + 1, hl ),
                inc
            )
        };
        for ( let radius = 1; radius <= ps && radius <= wl; radius++ ) {
            const delta = Math.min( ringHeights[ radius - 1 ], hl );
            offsets[ radius ].forEach( ({ dq, dr, ds }) => {
                const k = `${hex.q + dq}:${hex.r + dr}:${hex.s + ds}`;
                result[ k ] = changeHexHeight(
                    { height: old[ k ]?.height, newHeight: newH[ k ] },
                    delta,
                    inc
                );
            });
        }
        const t1 = performance.now();
        if ( t1 - t0 > 4 ) console.warn( `computeNewHeights: ${( t1 - t0 ).toFixed( 1 )}ms` );

        return result;
    }, []);

    const applyNewHeights = useCallback( ( hex, inc ) => {
        setNewHeightData( prev => ({ ...prev, ...computeNewHeights( hex, inc ) }) );
    }, []);

    // --- Commit new heights to hexData on mouse-up ---

    const timerIdRef = useRef( null );
    const rafRef = useRef( null );

    const queueRender = useCallback( ( newHexData, skipUndo ) => {
        if ( timerIdRef.current )
            clearTimeout( timerIdRef.current );

        const newTimeoutID = setTimeout( () => {
            postRender( hexagonsRef.current, newHexData );

            if ( !skipUndo )
            {
                setUndoStack( old => {
                    const newUndoStack = Object.keys( newHexData ).length 
                        ? [ ...old, JSON.stringify( newHexData ) ] 
                        : [ '{}' ];
                    return newUndoStack;
                });
            }
            timerIdRef.current = null;
        }, 300 );

        timerIdRef.current = newTimeoutID;
    }, []);

    const commitNewHeights = useCallback( () => {
        const ps   = penSizeRef.current;
        const wl   = widthLimitRef.current;
        const hl   = heightLimitRef.current;
        const prof = profileRef.current;
        const inc  = incrementRef.current;
        const ls   = lineStartRef.current;
        const ringHeights = profileHeights[ prof ][ ps ];

        setHexData( old => {
            let newObjects;

            if ( ls ) {
                // Line mode: resolve line + pen-width heights from lineData
                const lineKeys = Object.keys( lineData );
                const allKeys = GridGenerator[ area ]( size, size ).map( hex => makeKey( hex ) );

                newObjects = allKeys.reduce( ( acc, cur ) => {
                    let lineHeight;
                    if ( lineKeys.includes( cur ) ) 
                        lineHeight = ps + 1;
                    else {
                        const curHex = unMakeKey( cur );
                        const closestLineKey = lineKeys.reduce( ( closest, key ) => {
                            const d = HexUtils.distance( unMakeKey( key ), curHex );
                            return ( d < closest.d ) ? { d, key } : closest;
                        }, { d: 100000 });

                        if ( closestLineKey.d <= Math.min( ringHeights.length, wl ) )
                            lineHeight = ringHeights[ closestLineKey.d - 1 ];
                    }

                    if ( lineHeight )
                        lineHeight = Math.max( 0, ( old[ cur ]?.height ?? 0 ) + Math.min( hl, lineHeight ) * inc );

                    return {
                        ...acc,
                        [ cur ]: {
                            height: lineHeight ?? old[ cur ]?.height ?? 0
                        }
                    };
                }, {});
            } else {
                // Normal drag: merge newHeightData into heights
                newObjects = { ...old };
                Object.entries( newHeightData ).forEach( ([ key, nh ]) => {
                    if ( nh != null )
                        newObjects[ key ] = { height: nh };
                });
            }

            queueRender( newObjects );
            return newObjects;
        });

        setNewHeightData({});
        setLineData({});
    }, [ area, size, lineData, newHeightData, queueRender ]);

    // --- Fill ---

    const fill = useCallback( () => {
        setHexData( old => {
            const newObjects = hexagons.reduce( ( acc, hex ) => {
                const k = hex.data.key;
                return { ...acc, [ k ]: { height: ( old[ k ]?.height ?? 0 ) + 1 } };
            }, { ...old });
            queueRender( newObjects );
            return newObjects;
        });
    }, [ hexagons, queueRender ]);

    // --- Clear / Undo ---

    const clearData = useCallback( () => {
        console.log( 'clear' );
        setHexData({});
        setNewHeightData({});
        setPenData({});
        setLineData({});
        queueRender({});
        setFilePath( null );
    }, [ queueRender ]);

    const undo = useCallback( () => {
        if ( undoStack.length > 1 )
        {
            setUndoStack( old => {
                const json = old[ old.length - 2 ];
                const previous = JSON.parse( json );
                setHexData( previous );
                queueRender( previous, true );
                return [ ...old.slice( 0, old.length - 1 ) ];
            });
        }
    }, [ undoStack, queueRender ]);

    // --- Open / Save / Save As ---
    // The dialogs come from tauri-plugin-dialog; the actual reading and writing is done by the
    // save_terrain / load_terrain commands in Rust, so saving to a known path is silent.

    const reportError = ( title, err ) => {
        console.error( title, err );
        dialog?.message( String( err ), { title, kind: 'error' });
    };

    const buildSaveData = () => JSON.stringify({
        hexData,
        penSize,
        area,
        hexSize,
        size,
        profile,
        heightLimit,
        widthLimit,
        textMode
    }, undefined, 4 );

    const applyLoadedData = ( path, data ) => {
        setFilePath( path );
        setHexData( data.hexData );
        setPenSize( data.penSize );
        setArea( data.area );
        setHexSize( data.hexSize );
        setSize( data.size );
        setProfile( data.profile );
        setHeightLimit( data.heightLimit );
        setWidthLimit( data.widthLimit );
        setTextMode( normaliseTextMode( data.textMode ?? data.showText ) );
        setNewHeightData({});
        setPenData({});
        setLineData({});
        setHexagons( GridGenerator[ data.area ]( data.size, data.size ).map( hex => ({ ...hex, data: { key: makeKey( hex ) } }) ) );
        queueRender( data.hexData );
    };

    const openFile = async () => {
        try {
            const path = await dialog.open({ multiple: false, directory: false, filters: HT_FILTERS, defaultPath: filePath ?? DEFAULT_DIR });
            if ( !path )
                return;
            applyLoadedData( path, JSON.parse( await invoke( 'load_terrain', { path }) ) );
        } catch ( err ) {
            reportError( 'Open failed', err );
        }
    };

    const showToast = useCallback( message => {
        clearTimeout( toastTimerRef.current );
        setToast( message );
        toastTimerRef.current = setTimeout( () => setToast( null ), 2000 );
    }, []);

    const saveToPath = async path => {
        await invoke( 'save_terrain', { path, contents: buildSaveData() });
        setFilePath( path );
        showToast( `Saved ${baseName( path )}` );
    };

    const saveAs = async () => {
        try {
            const picked = await dialog.save({ filters: HT_FILTERS, defaultPath: filePath ?? `${DEFAULT_DIR}/terrain.ht` });
            if ( !picked )
                return;
            await saveToPath( withHtExtension( picked ) );
        } catch ( err ) {
            reportError( 'Save failed', err );
        }
    };

    const save = async () => {
        if ( !filePath ) {
            await saveAs();
            return;
        }
        try {
            await saveToPath( filePath );
        } catch ( err ) {
            reportError( 'Save failed', err );
        }
    };

    // Show the current file in the window title (the native title bar as well as document.title)
    useEffect( () => {
        const title = filePath ? `${baseName( filePath )} - HexTerrain` : 'HexTerrain';
        document.title = title;
        window.__TAURI__?.window?.getCurrentWindow().setTitle( title )
            .catch( err => console.error( 'setTitle failed', err ) );
    }, [ filePath ]);

    // --- Mouse handlers ---

    const doMouseDown = useCallback( e => {
        const inc = e.shiftKey ? -1 : e.ctrlKey ? 0 : 1;
        const ls  = e.altKey ? currentHexRef.current.state.hex : null;

        setDraggedHexes([ currentHexRef.current.data.key ]);
        setIncrement( inc );
        setLineStart( ls );
        incrementRef.current = inc;
        lineStartRef.current = ls;

        if ( ls ) 
            updateLineOverlay( currentHexRef.current.state.hex, ls );
        else 
            applyNewHeights( currentHexRef.current.state.hex, inc );
        
    }, [ applyNewHeights, updateLineOverlay ]);

    const doMouseUp = useCallback( () => {
        if ( draggedHexesRef.current )
        {
            commitNewHeights();
            setDraggedHexes( null );
            setIncrement( null );
            setLineStart( null );
            incrementRef.current = null;
            lineStartRef.current = null;
        }
    }, [ commitNewHeights ]);

    const doMouseEnter = useCallback( ( e, h ) => {
        // Cancel any frame that hasn't fired yet — we only want the latest hex.
        if ( rafRef.current )
            cancelAnimationFrame( rafRef.current );

        rafRef.current = requestAnimationFrame( () => {

            // At the top of the rAF callback in doMouseEnter:
            const t0 = performance.now();

            rafRef.current = null;

            currentHexRef.current = h;

            const inc = incrementRef.current;
            const ls  = lineStartRef.current;
            const dragging = draggedHexesRef.current;

            if ( dragging )
                draggedHexesRef.current.push( h.data.key );

            if ( ls ) 
                updateLineOverlay( h.state.hex, ls );
            else if ( dragging && inc != null ) {
                // Dragging without line mode: update pen overlay + new heights
                updatePenOverlay( h.state.hex );
                applyNewHeights( h.state.hex, inc );
            } else {
                // Just hovering: only update the pen highlight
                updatePenOverlay( h.state.hex );
            }

            // At the bottom of the rAF callback:
            const t1 = performance.now();
            if ( t1 - t0 > 8 ) // flag anything taking more than half a frame
                console.warn( `mouseEnter took ${( t1 - t0 ).toFixed( 1 )}ms` );
        });
    }, [ updatePenOverlay ]);

    const doMouseLeave = useCallback( () => {
        if ( rafRef.current ) {
            cancelAnimationFrame( rafRef.current );
            rafRef.current = null;
        }
        clearPens();
    }, [ clearPens ]);

    useEffect( () => {
        const keyDownHandler = event => {
            if ( event.key === 'z' && event.ctrlKey ) {
                event.preventDefault();
                undo();
            }
        };
        document.addEventListener( 'keydown', keyDownHandler );
        return () => document.removeEventListener( 'keydown', keyDownHandler );
    }, [ undo ]);

    const [ gridRef, gridSize ] = useElementSize();
    const SPACING = 1.01;   // keep in sync with <Layout spacing={...}>
    const SQRT3   = Math.sqrt( 3 );

    // inside App, after hexList and gridSize are defined:
    // Colour band setup, from the highest committed height: the height covered by each band, and
    // the index of the top band. It only changes when the highest height crosses a band boundary,
    // and deliberately ignores newHeightData, so painting a stroke doesn't recolour the grid
    // mid-drag; preview heights above the top band are clamped by the CSS.
    const colourScale = useMemo( () => {
        const highest = Object.values( hexData ).reduce( ( m, d ) => Math.max( m, d?.height ?? 0 ), 0 );
        const interval = BAND_INTERVALS.find( n => highest / n <= MAX_BANDS ) ?? BAND_INTERVALS.at( -1 );
        return { interval, maxBand: Math.max( 1, Math.floor( highest / interval ) ) };
    }, [ hexData ]);

    // Size and viewBox for the SVG. The SVG is at least as big as its container, and bigger when
    // the grid doesn't fit, in which case the container scrolls.
    const gridView = useMemo( () => {
        if ( !gridSize.width || !hexList.length )
            return { width: gridSize.width, height: gridSize.height, viewBox: '0 0 1 1' };

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;

        // Pointy-top hex centres, as laid out by <Layout flat={false}>
        hexList.forEach( hex => {
            const x = hexSize * SQRT3 * ( hex.q + hex.r / 2 ) * SPACING;
            const y = hexSize * 1.5 * hex.r * SPACING;
            minX = Math.min( minX, x );
            maxX = Math.max( maxX, x );
            minY = Math.min( minY, y );
            maxY = Math.max( maxY, y );
        });

        // Grow from hex centres to hex edges
        minX -= hexSize * SQRT3 / 2;
        maxX += hexSize * SQRT3 / 2;
        minY -= hexSize;
        maxY += hexSize;

        const pad = 10;
        const width  = Math.max( gridSize.width,  Math.ceil( maxX - minX + 2 * pad ) );
        const height = Math.max( gridSize.height, Math.ceil( maxY - minY + 2 * pad ) );

        // Centre the grid in the view. If it fits, that centres it in the container; if it doesn't,
        // the view is the grid plus padding, so this pins it to the top-left of the scrollable area.
        const x = ( minX + maxX ) / 2 - width  / 2;
        const y = ( minY + maxY ) / 2 - height / 2;

        return { width, height, viewBox: `${x} ${y} ${width} ${height}` };
    }, [ hexList, hexSize, gridSize ]);

    return (
        <div className="App" >
            <div className='flexRow' style={{ padding: 4 }}>
                <FileButtons onClear={clearData} onOpen={openFile} onSave={save} onSaveAs={saveAs} />
                <Button label="brush" onClick={() => queueRender( hexData )}/>
                <Button label="exposure_plus_1" onClick={fill}/>
                <Button label="undo" onClick={undo} disabled={undoStack.length <= 1}/>
                <NumberField label={"Size"} value={size} setValue={newValue => {
                    setSize( newValue );
                    setHexagons( GridGenerator[ area ]( newValue, newValue ).map( hex => ({ ...hex, data: { key: makeKey( hex ) } }) ) );
                }} min={1}/>
                <NumberField label={"Hex Size"} value={hexSize} setValue={setHexSize} min={10} increment={5}/>
                <NumberField label={"Pen"} value={penSize} max={5} setValue={newValue => {
                    setPenSize( newValue );
                    setHeightLimit( newValue + 1 );
                    setWidthLimit( newValue );
                }} min={0}/>
                <Dropdown label="Pen Profile" options={Profiles} value={profile} onChange={setProfile} />
                <Dropdown label="Area Shape" options={Areas} value={area} onChange={newArea => {
                    setArea( newArea );
                    setHexagons( GridGenerator[ newArea ]( size, size ).map( hex => ({ ...hex, data: { key: makeKey( hex ) } }) ) );
                }} />
                <NumberField label={"H Limit"} value={heightLimit} setValue={setHeightLimit} min={1} max={penSize + 1}/>
                <NumberField label={"W Limit"} value={widthLimit} setValue={setWidthLimit} min={0} max={penSize}/>
                <Dropdown label="Text" options={TextModes} value={textMode} onChange={setTextMode} />
            </div>
            <div className='toastAnchor'>
                {toast && <div className='toast' role='status'>{toast}</div>}
            </div>
            <div
                ref={gridRef}
                className='gridContainer'
                style={{
                    '--interval': colourScale.interval,
                    '--maxband':  colourScale.maxBand,
                    // Scroll when the grid is bigger than the container. These are set here rather than
                    // in App.css so they override any overflow: hidden there; the absolutely
                    // positioned SVG needs this to be its containing block for the scrolling to work.
                    position:     'relative',
                    overflow:     'auto',
                    colorScheme:  'dark'    // dark scrollbars to suit the black background
                }}
            >
                {gridSize.width > 0 && (
                    <HexGrid
                        width={gridView.width}
                        height={gridView.height}
                        viewBox={gridView.viewBox}
                        className='hexgrid'
                        onMouseDown={e => e.preventDefault()}
                        style={{ userSelect: 'none', WebkitUserSelect: 'none', background: '#000' }}
                    >
                        <Layout size={{ x: hexSize, y: hexSize }} flat={false} space={0} spacing={1.01}>
                            {hexList.map( ( hex, i ) => (
                                <HexCell
                                    key={i}
                                    hex={hex}
                                    i={i}
                                    hexSize={hexSize}
                                    textMode={textMode}
                                    height={hexData[ hex.data.key ]?.height ?? 0}
                                    newHeight={newHeightData[ hex.data.key ] ?? null}
                                    pen={penData[ hex.data.key ] ?? null}
                                    linePos={lineData[ hex.data.key ] ?? null}
                                    onMouseDown={doMouseDown}
                                    onMouseUp={doMouseUp}
                                    onMouseEnter={doMouseEnter}
                                    onMouseLeave={doMouseLeave}
                                />
                            ) )}
                        </Layout>
                    </HexGrid>
                )}
            </div>
        </div>
    );
}

export default App;

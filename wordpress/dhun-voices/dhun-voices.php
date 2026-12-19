<?php
/**
 * Plugin Name: Zapplink Voices
 * Description: 24 free text-to-speech voices (English + Hindi). Add [dhun_voices] to any page or post.
 * Version: 1.0.0
 * Author: Digy Service
 * License: Apache-2.0
 */
if ( ! defined( 'ABSPATH' ) ) { exit; }

// [dhun_voices height="1200"]  -> embeds the voices page. Full-page link: [dhun_voices link="1"]
add_shortcode( 'dhun_voices', function ( $atts ) {
	$a   = shortcode_atts( array( 'height' => '1400', 'link' => '' ), $atts, 'dhun_voices' );
	$url = esc_url( plugins_url( 'app/index.html', __FILE__ ) );
	if ( $a['link'] ) {
		return '<a href="' . $url . '" target="_blank" rel="noopener">Open Zapplink Voices</a>';
	}
	$h = max( 600, (int) $a['height'] );
	return '<iframe src="' . $url . '" title="Zapplink Voices" loading="lazy" allow="autoplay" '
		. 'style="width:100%;height:' . $h . 'px;border:0;border-radius:16px;background:#07060d"></iframe>';
} );

// On activation, create a "Voices" page with the shortcode (once).
register_activation_hook( __FILE__, function () {
	if ( get_option( 'dhun_voices_page_id' ) ) { return; }
	$id = wp_insert_post( array(
		'post_title'   => 'Voices',
		'post_name'    => 'voices',
		'post_content' => '[dhun_voices]',
		'post_status'  => 'publish',
		'post_type'    => 'page',
	) );
	if ( $id && ! is_wp_error( $id ) ) { update_option( 'dhun_voices_page_id', $id ); }
} );
